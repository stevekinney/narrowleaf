import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import {
  completeSeededWithoutJavaScript,
  doneRows,
  doneWrapper,
  locationOf,
  pagesNavigation,
} from "./support/completed-tasks.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { signal } from "./support/held-navigation.ts";
import { tabTo } from "./support/keyboard.ts";
import { signInAs } from "./support/sign-in.ts";

function olderLink(page: Page) {
  return page.getByRole("link", { name: "Older", exact: true });
}

function newestLink(page: Page) {
  return page.getByRole("link", { name: "Newest", exact: true });
}

function fitsWidth(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
}

test("a fresh person sees the empty state, with nothing else", async ({
  page,
}, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  await page.goto("/inbox/done");
  await expect(
    page.getByRole("heading", { level: 2, name: "Nothing done yet" }),
  ).toBeVisible();
  await expect(
    page.getByText("Tasks you check off in your Inbox show up here."),
  ).toBeVisible();
  await expect(pagesNavigation(page)).toHaveCount(0);
  await expect(page.getByText("Completed tasks stay here.")).toHaveCount(0);
  await expect(doneWrapper(page)).toHaveCount(0);
  await expectNoSeriousViolations(page);

  await page.getByRole("link", { name: "Go to your Inbox" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/inbox");
});

test("Done lists the newest 20 under Today, with its filters and skip link", async ({
  page,
  browser,
}, testInfo) => {
  await completeSeededWithoutJavaScript(page, browser, testInfo);
  await page.goto("/inbox/done");

  await expect(page).toHaveTitle("Done · Inbox · Narrowleaf");
  await expect(page.locator("h1")).toHaveText("Inbox");
  const filters = page.getByRole("navigation", { name: "Show tasks" });
  await expect(filters.getByRole("link", { name: "Done" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    filters.getByRole("link", { name: "To do" }),
  ).not.toHaveAttribute("aria-current");
  await expect(
    page
      .getByRole("navigation", { name: "Lists" })
      .getByRole("link", { name: /^Inbox/ }),
  ).toHaveAttribute("aria-current", "page");

  await expect(page.getByText("Newest 20 of 25")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Today" }),
  ).toBeVisible();
  await expect(doneRows(page)).toHaveCount(20);
  await expect(
    doneRows(page).getByRole("img", { name: "Completed" }),
  ).toHaveCount(20);
  await expect(doneRows(page).getByText(/^Completed at /)).toHaveCount(20);
  await expect(page.getByText("Completed tasks stay here.")).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  await expectNoSeriousViolations(page);

  await page.goto("/inbox/done");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to completed tasks" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await tabTo(page, olderLink(page));
});

test("Older and Newest page through the done list", async ({
  page,
  browser,
}, testInfo) => {
  await completeSeededWithoutJavaScript(page, browser, testInfo);
  await page.goto("/inbox/done");

  await olderLink(page).click();
  await expect(page).toHaveURL(/\?cursor=/);
  await expect(doneRows(page)).toHaveCount(5);
  await expect(page.getByText("Older tasks · 25 in all")).toBeVisible();
  await expect(newestLink(page)).toBeVisible();
  await expect(olderLink(page)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 2, name: "Today" }),
  ).toBeVisible();
  await expectNoSeriousViolations(page);

  await newestLink(page).click();
  await expect(page).toHaveURL(
    (url) => url.pathname + url.search === "/inbox/done",
  );
  await expect(doneRows(page)).toHaveCount(20);

  await page.goto("/inbox/done?cursor=garbage");
  await expect(doneRows(page)).toHaveCount(20);
  await expect(page.getByText("Newest 20 of 25")).toBeVisible();
});

test("a navigation over 300 ms marks the done list busy until the page arrives", async ({
  page,
  browser,
}, testInfo) => {
  await completeSeededWithoutJavaScript(page, browser, testInfo);
  await page.goto("/inbox/done");
  await expect(doneRows(page)).toHaveCount(20);
  // Held until the checks are done, so they can't run on a page that has already settled.
  const release = signal();
  await page.route("**/*.data*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await release.promise;
    await route.continue();
  });
  await olderLink(page).click();
  const wrapper = doneWrapper(page);
  await expect(wrapper).toHaveAttribute("aria-busy", "true");
  await expect(wrapper).toHaveCSS("opacity", "0.6");
  // The issue dims the list to 60% while it loads, so muted text can't meet contrast for that
  // moment (41 nodes fail it). Everything else is still checked; the page is checked again, with
  // contrast, once it settles.
  await expectNoSeriousViolations(page, { disableRules: ["color-contrast"] });
  await expect(wrapper).toHaveAttribute("aria-busy", "true");
  release.resolve();
  await expect(doneRows(page)).toHaveCount(5);
  await expect(wrapper).not.toHaveAttribute("aria-busy");
  await expectNoSeriousViolations(page);
  expect(locationOf(page)).toMatch(/^\/inbox\/done\?cursor=/);
});

test("a long title and a long link never make the page scroll sideways at 320 px", async ({
  page,
  browser,
}, testInfo) => {
  await completeSeededWithoutJavaScript(page, browser, testInfo);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/inbox/done");
  await expect(doneRows(page)).toHaveCount(20);
  expect(await fitsWidth(page)).toBe(true);
  await expectNoSeriousViolations(page);

  await olderLink(page).click();
  await expect(doneRows(page)).toHaveCount(5);
  expect(await fitsWidth(page)).toBe(true);
  await expectNoSeriousViolations(page);
});
