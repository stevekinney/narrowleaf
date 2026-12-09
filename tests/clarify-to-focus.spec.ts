import { expect, test, type Page } from "@playwright/test";
import {
  actionBox,
  cancelLink,
  clarifyLink,
  clarifyTo,
  doneRows,
  fitsWidth,
  focusLink,
  focusRows,
  listsNavigation,
  meetup,
  nextActionField,
  originalCapture,
  outlineWhenFocused,
  saveNextAction,
  tickAction,
  venueAction,
} from "./support/clarify.ts";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";
import { capture, idOf, openInbox, statusRegion } from "./support/mark-done.ts";

/** Captures, clarifies and completes one action, and leaves the person on Done. */
async function finishOneAction(
  page: Page,
  options: { original: string; action: string },
) {
  await listsNavigation(page)
    .getByRole("link", { name: /^Inbox/ })
    .click();
  await capture(page, options.original);
  await clarifyTo(page, options);
  await focusLink(page).click();
  await expect(focusRows(page)).toHaveCount(1);
  await tickAction(page, options.action);
  await expect(page.getByText("No next actions")).toBeVisible();
  await page.goto("/inbox/done");
}

test("capture, clarify, finish from Focus and recover the wording from Done, by keyboard", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, meetup);

  await test.step("Focus sits beside Inbox and the Inbox row offers Clarify", async () => {
    await expect(focusLink(page)).toBeVisible();
    await expect(focusLink(page)).not.toHaveAttribute("aria-current");
    await expectNoSeriousViolations(page);
  });

  await test.step("Clarify shows the wording and checks the field before it saves", async () => {
    await tabTo(page, clarifyLink(page, meetup));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/inbox\/[0-9a-f-]+\/clarify$/);
    await expect(page).toHaveTitle("Clarify · Narrowleaf");
    await expect(page.locator("h1")).toHaveText("Clarify");
    await expect(page.getByText(meetup, { exact: true })).toBeVisible();
    await expect(nextActionField(page)).toHaveValue("");
    await expectNoSeriousViolations(page);
    await tabTo(page, nextActionField(page));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveText("Enter your next action.");
    await expect(nextActionField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(nextActionField(page)).toBeFocused();
    await expectNoSeriousViolations(page);
    await nextActionField(page).fill("x".repeat(501));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "Keep it under 500 characters.",
    );
    await expect(nextActionField(page)).toHaveValue("x".repeat(501));
  });

  await test.step("Saving empties the Inbox and the capture is not in it", async () => {
    await nextActionField(page).fill(venueAction);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL((url) => url.pathname === "/inbox");
    await expect(page.getByText("Your Inbox is clear")).toBeVisible();
    await expect(page.getByText(meetup)).toHaveCount(0);
  });

  await test.step("Focus lists the action and keyboard completes it", async () => {
    await tabTo(page, focusLink(page));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL((url) => url.pathname === "/focus");
    await expect(page).toHaveTitle("Focus · Narrowleaf");
    await expect(focusLink(page)).toHaveAttribute("aria-current", "page");
    await expect(page.locator("h1")).toHaveText("Focus");
    await expect(focusRows(page)).toHaveCount(1);
    await expect(focusRows(page)).toContainText(venueAction);
    await expect(focusRows(page)).toContainText("Added just now");
    await expect(page.getByText(meetup)).toHaveCount(0);
    await expectNoSeriousViolations(page);
    await tabTo(page, actionBox(page, venueAction));
    await page.keyboard.press("Space");
    await expect(statusRegion(page)).toHaveText(
      `“${venueAction}” moved to Done.`,
    );
    await expect(
      page.getByRole("heading", { level: 2, name: "No next actions" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Focus" }),
    ).toBeFocused();
    await expectNoSeriousViolations(page);
    await page.reload();
    await expect(focusRows(page)).toHaveCount(0);
  });

  await test.step("Done holds one authored row whose disclosure recovers the capture", async () => {
    await page.goto("/inbox/done");
    await expect(doneRows(page)).toHaveCount(1);
    await expect(doneRows(page)).toContainText(venueAction);
    await expect(
      page.getByRole("heading", { level: 2, name: "Today" }),
    ).toBeVisible();
    await expect(page.getByText(meetup)).toBeHidden();
    await tabTo(page, originalCapture(page));
    await page.keyboard.press("Enter");
    await expect(page.getByText(meetup, { exact: true })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.reload();
    await originalCapture(page).click();
    await expect(page.getByText(meetup, { exact: true })).toBeVisible();
  });
});

test("Cancel leaves the capture in the Inbox and Focus empty", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, meetup);
  await clarifyLink(page, meetup).click();
  await nextActionField(page).fill("Never saved");
  await cancelLink(page).click();
  await expect(page).toHaveURL((url) => url.pathname === "/inbox");
  await expect(clarifyLink(page, meetup)).toBeVisible();
  await focusLink(page).click();
  await expect(page.getByText("No next actions")).toBeVisible();
});

test("a temporary 503 keeps the draft and the capture, and Try again saves it", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, meetup);
  await clarifyLink(page, meetup).click();
  let posts = 0;
  const bodies: string[] = [];
  await page.route("**/inbox/*/clarify.data*", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    posts += 1;
    bodies.push(route.request().postData() ?? "");
    if (posts === 1) await route.fulfill({ status: 503 });
    else await route.continue();
  });
  await nextActionField(page).fill(venueAction);
  await saveNextAction(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Couldn't save your next action. Try again.",
  );
  await expect(nextActionField(page)).toHaveValue(venueAction);
  await expect(page).toHaveURL(/\/clarify$/);
  await expectNoSeriousViolations(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/inbox");
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toContain(
    encodeURIComponent(venueAction).replaceAll("%20", "+"),
  );
  await focusLink(page).click();
  await expect(focusRows(page)).toContainText(venueAction);
});

test("an unexpected 500 shows the error page with its reference, not the retry form, and writes nothing", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, meetup);
  await clarifyLink(page, meetup).click();
  await page.route("**/inbox/*/clarify.data*", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await route.fulfill({ status: 500, body: "boom" });
  });
  await nextActionField(page).fill(venueAction);
  await saveNextAction(page).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Something went wrong on our side",
    }),
  ).toBeVisible();
  await expect(page.getByText("mention this reference")).toBeVisible();
  await expect(page.locator("code")).toHaveText(
    /^req [0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/,
  );
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(nextActionField(page)).toHaveCount(0);
  await expectNoSeriousViolations(page);
  await page.unroute("**/inbox/*/clarify.data*");
  await page.goto("/focus");
  await expect(page.getByText("No next actions")).toBeVisible();
});

test("without JavaScript the form keeps its draft after a rejection and saves on the next try", async ({
  page,
  browser,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, meetup);
  const id = await idOf(page, meetup);
  const plainContext = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: testInfo.project.use.baseURL ?? "",
  });
  const plain = await plainContext.newPage();
  await plain.goto(`/inbox/${id}/clarify`);
  await nextActionField(plain).fill("   ");
  await saveNextAction(plain).click();
  await expect(plain.getByRole("alert")).toHaveText("Enter your next action.");
  await expect(nextActionField(plain)).toBeFocused();
  await nextActionField(plain).fill(venueAction);
  await saveNextAction(plain).click();
  await expect(plain).toHaveURL((url) => url.pathname === "/inbox");
  await plain.goto("/focus");
  await expect(plain.getByText(venueAction)).toBeVisible();
  await plainContext.close();
});

for (const width of [390, 320]) {
  test(`long wording wraps at ${String(width)} px on every screen and its controls stay reachable`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await page.setViewportSize({ width, height: 800 });
    const longOriginal = `Original${"a".repeat(180)}`;
    const longAction = `Action${"b".repeat(180)}`;
    await capture(page, longOriginal);
    expect(await fitsWidth(page)).toBe(true);
    await clarifyLink(page, longOriginal).click();
    await nextActionField(page).fill(longAction);
    expect(await fitsWidth(page)).toBe(true);
    for (const control of [saveNextAction(page), cancelLink(page)]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    await saveNextAction(page).click();
    await focusLink(page).click();
    await expect(focusRows(page)).toContainText(longAction);
    expect(await fitsWidth(page)).toBe(true);
    await expectNoSeriousViolations(page);
    await tickAction(page, longAction);
    await expect(page.getByText("No next actions")).toBeVisible();
    await page.goto("/inbox/done");
    await originalCapture(page).click();
    await expect(page.getByText(longOriginal, { exact: true })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    await expect(originalCapture(page)).toBeInViewport({ ratio: 1 });
    await expectNoSeriousViolations(page);
  });
}

test("in forced-colours mode the Clarify, Focus and Done controls draw an outline when focused", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await page.emulateMedia({ forcedColors: "active" });
  await capture(page, meetup);
  await clarifyLink(page, meetup).click();
  for (const control of [
    nextActionField(page),
    saveNextAction(page),
    cancelLink(page),
  ]) {
    expect(await outlineWhenFocused(page, control)).not.toBe("none");
  }
  await nextActionField(page).fill(venueAction);
  await saveNextAction(page).click();
  await focusLink(page).click();
  expect(await outlineWhenFocused(page, actionBox(page, venueAction))).not.toBe(
    "none",
  );
  await tickAction(page, venueAction);
  await expect(page.getByText("No next actions")).toBeVisible();
  await page.goto("/inbox/done");
  expect(await outlineWhenFocused(page, originalCapture(page))).not.toBe(
    "none",
  );
});

test("two clarified actions complete one at a time and focus moves to the next control", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "First capture");
  await capture(page, "Second capture");
  await clarifyTo(page, { original: "First capture", action: "First action" });
  await clarifyTo(page, {
    original: "Second capture",
    action: "Second action",
  });
  await focusLink(page).click();
  await expect(focusRows(page)).toHaveCount(2);
  await tabTo(page, actionBox(page, "Second action"));
  await page.keyboard.press("Space");
  await expect(actionBox(page, "First action")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("heading", { level: 1, name: "Focus" }),
  ).toBeFocused();
  await expect(focusRows(page)).toHaveCount(0);
  await finishOneAction(page, { original: "Third", action: "Third action" });
  await expect(doneRows(page)).toHaveCount(3);
});
