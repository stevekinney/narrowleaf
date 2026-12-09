import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { signal } from "./support/held-navigation.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  box,
  capture,
  countCompletes,
  countReads,
  dataPattern,
  failedCopy,
  failWith,
  failure,
  idOf,
  interceptComplete,
  openInbox,
  row,
  rows,
  statusRegion,
  tick,
  tryAgain,
} from "./support/mark-done.ts";

/** Holds this task's complete `POST` until `release`, then lets it through. */
async function holdComplete(page: Page, id: string) {
  const gate = signal();
  await interceptComplete(page, id, async (route) => {
    await gate.promise;
    await route.continue();
  });
  return gate.resolve;
}

for (const status of [500, "abort"] as const) {
  test(`a ${String(status)} keeps the page, the task and the person's place, and Try again finishes it`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await capture(page, "Renew passport");
    const id = await idOf(page, "Renew passport");
    await interceptComplete(page, id, failWith(status));
    const reads = countReads(page);
    await tick(page, "Renew passport");

    await expect(failure(page)).toBeVisible();
    // A returned failure skips the automatic revalidation, so the loader doesn't run again.
    await page.waitForTimeout(300);
    expect(reads()).toBe(0);
    await expect(page.getByText(failedCopy)).toBeVisible();
    await expect(page.locator("h1")).toHaveText("Inbox");
    await expect(box(page, "Renew passport")).not.toBeChecked();
    await expect(box(page, "Renew passport")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(tryAgain(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(1);

    await page.unroute(dataPattern);
    await tryAgain(page).click();
    await expect(rows(page)).toHaveCount(0);
    await expect(statusRegion(page)).toHaveText(
      "“Renew passport” moved to Done.",
    );
    await expect(page.getByText("Your Inbox is clear")).toBeVisible();
  });
}

test("a retry is pending at once, keeps focus on the box, and fails again the same way", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "Renew passport");
  const id = await idOf(page, "Renew passport");
  await interceptComplete(page, id, failWith(500));
  await tick(page, "Renew passport");
  await expect(failure(page)).toBeVisible();
  await page.unroute(dataPattern);

  const bodies: string[] = [];
  const gate = signal();
  await interceptComplete(page, id, async (route) => {
    bodies.push(route.request().postData() ?? "");
    await gate.promise;
    await route.fulfill({ status: 500 });
  });
  await tryAgain(page).click();

  const task = box(page, "Renew passport");
  await expect(row(page, "Renew passport")).toContainText("Saving…");
  await expect(task).toBeChecked();
  await expect(task).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(task).toBeFocused();

  gate.resolve();
  await expect(failure(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(task).not.toBeChecked();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain(`id=${id}`);
  expect(await task.getAttribute("value")).toBe(id);
});

test("focus goes to the row that took the place, then the row above, then the capture field", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B", "C");
  await expect(rows(page).locator("label")).toHaveText(["C", "B", "A"]);

  await tick(page, "B");
  await expect(rows(page)).toHaveCount(2);
  await expect(box(page, "A")).toBeFocused();

  await tick(page, "A");
  await expect(rows(page)).toHaveCount(1);
  await expect(box(page, "C")).toBeFocused();

  await tick(page, "C");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("#capture")).toBeFocused();
});

test("the last row of a later page sends focus to main and the person back to the Inbox", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo, { seed: true });
  await page.getByRole("link", { name: "Older tasks" }).click();
  await expect(page).toHaveURL(/\?cursor=/);
  await expect(rows(page)).toHaveCount(5);
  await expectNoSeriousViolations(page);
  for (let remaining = 5; remaining > 0; remaining -= 1) {
    await rows(page).first().locator("label").click();
    if (remaining > 1) await expect(rows(page)).toHaveCount(remaining - 1);
  }
  await expect(page).toHaveURL(
    (url) => url.pathname === "/inbox" && url.search === "",
  );
  await expect(rows(page)).toHaveCount(20);
  await expect(page.locator("main")).toBeFocused();
});

for (const variant of ["capture field", "another row", "nothing"] as const) {
  test(`focus is left alone when the person moved to the ${variant} meanwhile`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await capture(page, "A", "B");
    const release = await holdComplete(page, await idOf(page, "B"));
    await tick(page, "B");
    await expect(box(page, "B")).toBeChecked();

    if (variant === "capture field") await page.locator("#capture").focus();
    else if (variant === "another row") await box(page, "A").focus();
    else {
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    }
    release();

    await expect(rows(page)).toHaveCount(1);
    if (variant === "capture field") {
      await expect(page.locator("#capture")).toBeFocused();
    } else {
      await expect(box(page, "A")).toBeFocused();
    }
  });
}

test("a row that is still saving is skipped when focus moves", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B", "C");
  const release = await holdComplete(page, await idOf(page, "A"));
  await tick(page, "A");
  await tick(page, "B");

  await expect(rows(page)).toHaveCount(2);
  await expect(box(page, "C")).toBeFocused();
  await expect(row(page, "A")).toContainText("Saving…");
  release();
  await expect(rows(page)).toHaveCount(1);
});

test("a failure stays in place while another row completes", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B", "C");
  await interceptComplete(page, await idOf(page, "A"), failWith(500));
  await tick(page, "A");
  await expect(failure(page)).toBeVisible();

  await tick(page, "C");
  await expect(rows(page)).toHaveCount(2);
  await expect(failure(page)).toBeVisible();
  await expect(row(page, "A")).toContainText(failedCopy);
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`Try again takes a real click at ${String(size.width)} px and sends the same id`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await page.setViewportSize(size);
    await capture(page, "Renew passport");
    const id = await idOf(page, "Renew passport");
    const posts = countCompletes(page, id);
    await interceptComplete(page, id, failWith(500));
    await tick(page, "Renew passport");
    await expect(failure(page)).toBeVisible();
    expect(posts()).toBe(1);

    await page.unroute(dataPattern);
    const release = await holdComplete(page, id);
    await tryAgain(page).click();
    const task = box(page, "Renew passport");
    await expect(task).toBeChecked();
    await expect(task).toHaveAttribute("aria-disabled", "true");
    expect(posts()).toBe(2);
    release();
    await expect(rows(page)).toHaveCount(0);
    expect(posts()).toBe(2);
  });
}

test("Try again is 44 px high on a phone", async ({ page }, testInfo) => {
  await openInbox(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "Renew passport");
  await interceptComplete(
    page,
    await idOf(page, "Renew passport"),
    failWith(500),
  );
  await tick(page, "Renew passport");
  await expect(failure(page)).toBeVisible();
  const height = (await tryAgain(page).boundingBox())?.height ?? 0;
  expect(height).toBeGreaterThanOrEqual(44);
});

test("a failed long row keeps its title beside the box and its alert underneath, at 320 px", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo, { seed: true });
  await page.setViewportSize({ width: 320, height: 640 });
  const first = rows(page).first();
  const id = (await first.getByRole("checkbox").getAttribute("value")) ?? "";
  await interceptComplete(page, id, failWith(500));
  await first.locator("label").click();
  await expect(failure(page)).toBeVisible();

  const checkbox = await first.getByRole("checkbox").boundingBox();
  const column = await first.locator("label").locator("xpath=..").boundingBox();
  const alert = await failure(page).boundingBox();
  if (checkbox === null || column === null || alert === null) {
    throw new Error("A box is missing.");
  }
  expect(column.x).toBeGreaterThan(checkbox.x + checkbox.width);
  expect(alert.y).toBeGreaterThanOrEqual(column.y + column.height);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoSeriousViolations(page);
});

test("every box is held while a capture is in flight, and none is after", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  const gate = signal();
  let completes = 0;
  await page.route(dataPattern, async (route) => {
    const body = route.request().postData() ?? "";
    if (route.request().method() !== "POST") await route.continue();
    else if (body.includes("intent=complete")) {
      completes += 1;
      await route.continue();
    } else {
      await gate.promise;
      await route.continue();
    }
  });
  const field = page.getByLabel("Capture a task");
  await field.fill("C");
  await field.press("Enter");

  await expect(box(page, "A")).toHaveAttribute("aria-disabled", "true");
  await expect(box(page, "B")).toHaveAttribute("aria-disabled", "true");
  await expect(
    page.locator('input[type="checkbox"]:not([aria-disabled="true"])'),
  ).toHaveCount(0);
  // The box is disabled, so a click that skips the actionability checks lands on nothing.
  await row(page, "A").locator("label").click({ force: true });
  expect(completes).toBe(0);

  gate.resolve();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "C")).toContainText("Captured just now");
  await expect(
    page.locator('input[type="checkbox"][aria-disabled="true"]'),
  ).toHaveCount(0);
  expect(completes).toBe(0);
});

test("a task that is already done leaves with no alert, and says it is in Done", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  const id = await idOf(page, "B");
  const response = await page.request.post("/inbox", {
    form: { intent: "complete", id },
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  await expect(box(page, "B")).toBeVisible();

  await tick(page, "B");
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(statusRegion(page)).toHaveText("“B” moved to Done.");
  await expect(box(page, "A")).toBeFocused();
});

test("a task the server doesn't know disappears quietly and the list is asked again", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  await interceptComplete(page, await idOf(page, "B"), async (route) => {
    await route.continue({
      postData: `intent=complete&id=${crypto.randomUUID()}`,
    });
  });
  const reads = countReads(page);
  await tick(page, "B");

  await expect(box(page, "B")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(statusRegion(page)).not.toContainText("moved to Done");
  // The 404 skips the automatic revalidation, so this read is the row's own request for one.
  await expect.poll(reads).toBe(1);
});

test("a session that ended keeps the row, shows the banner and holds every box", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  const response = await page.request.post("/sign-out", {
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);

  await tick(page, "B");
  await expect(
    page.getByRole("alert").filter({ hasText: "Your session ended" }),
  ).toBeVisible();
  await expect(box(page, "B")).not.toBeChecked();
  await expect(rows(page)).toHaveCount(2);
  await expect(failure(page)).toHaveCount(0);
  await expect(box(page, "A")).toHaveAttribute("aria-disabled", "true");
  await expect(box(page, "B")).toHaveAttribute("aria-disabled", "true");
  await expectNoSeriousViolations(page);
});

test("offline holds every box until the browser is back", async ({
  page,
  context,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  await context.setOffline(true);
  await expect(box(page, "A")).toHaveAttribute("aria-disabled", "true");
  await expect(box(page, "B")).toHaveAttribute("aria-disabled", "true");
  await expectNoSeriousViolations(page);
  await context.setOffline(false);
  await expect(
    page.locator('input[type="checkbox"][aria-disabled="true"]'),
  ).toHaveCount(0);
});

test("Try again waits while the browser is offline", async ({
  page,
  context,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "Renew passport");
  const id = await idOf(page, "Renew passport");
  const posts = countCompletes(page, id);
  await interceptComplete(page, id, failWith(500));
  await tick(page, "Renew passport");
  await expect(failure(page)).toBeVisible();

  await context.setOffline(true);
  await expect(tryAgain(page)).toHaveAttribute("aria-disabled", "true");
  // Playwright treats `aria-disabled` as disabled, so skip its checks to make the click anyway.
  await tryAgain(page).click({ force: true });
  await page.waitForTimeout(300);
  expect(posts()).toBe(1);
  await expect(failure(page)).toBeVisible();
  await context.setOffline(false);
});

test("without JavaScript the checked tasks are posted together", async ({
  page,
  browser,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B", "C");
  await expect(
    page.getByRole("button", { name: "Mark checked tasks done" }),
  ).toHaveCount(0);

  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: testInfo.project.use.baseURL ?? "",
  });
  const plain = await context.newPage();
  await plain.goto("/inbox");
  const submit = plain.getByRole("button", { name: "Mark checked tasks done" });
  await submit.click();
  await expect(rows(plain)).toHaveCount(3);

  await tick(plain, "A");
  await tick(plain, "B");
  await submit.click();
  await expect(rows(plain)).toHaveCount(1);
  await expect(plain.getByText("C", { exact: true })).toBeVisible();
  expect(new URL(plain.url()).pathname + new URL(plain.url()).search).toBe(
    "/inbox",
  );
  await context.close();
});

test("the keyboard ticks a box with Space and focus lands on the row below", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "A", "B");
  await tabTo(page, box(page, "B"));
  await page.keyboard.press("Space");
  await expect(rows(page)).toHaveCount(1);
  await expect(box(page, "A")).toBeFocused();
});

test("the states of a row are accessible and the page doesn't scroll sideways", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo, { seed: true });
  await expectNoSeriousViolations(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const first = rows(page).first();
  const id = (await first.getByRole("checkbox").getAttribute("value")) ?? "";
  const release = await holdComplete(page, id);
  await first.locator("label").click();
  await expect(first).toContainText("Saving…");
  await expectNoSeriousViolations(page);
  release();
  await expect(page.getByText("Newest 20 of 24")).toBeVisible();

  const second = rows(page).first();
  const secondId =
    (await second.getByRole("checkbox").getAttribute("value")) ?? "";
  await interceptComplete(page, secondId, failWith(500));
  await second.locator("label").click();
  await expect(failure(page)).toBeVisible();
  await expectNoSeriousViolations(page);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("the Inbox is accessible once the last task is done", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "Renew passport");
  await tick(page, "Renew passport");
  await expect(page.getByText("Your Inbox is clear")).toBeVisible();
  await expectNoSeriousViolations(page);
});
