import {
  expect,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { uniqueDevName } from "./development-user.ts";
import { rows } from "./mark-done.ts";
import { seedInbox } from "./seed.ts";
import { signInAs } from "./sign-in.ts";

/** The rows of every day group on the Done page. */
export function doneRows(page: Page): Locator {
  return page
    .getByRole("list", { name: "Completed tasks" })
    .getByRole("listitem");
}

export function doneWrapper(page: Page): Locator {
  return page.locator('[data-slot="completed-task-list"]');
}

export function pagesNavigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Pages" });
}

/** Where the page is, as a path and a query. */
export function locationOf(page: Page): string {
  const url = new URL(page.url());
  return url.pathname + url.search;
}

/**
 * Signs in as a new person, seeds the 25 sample tasks and completes all of them with JavaScript
 * off: the first 20 in one submit, then the other 5 in a second. The person stays signed in on
 * `page`, which still has JavaScript.
 */
export async function completeSeededWithoutJavaScript(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
): Promise<void> {
  await signInAs(page, uniqueDevName(testInfo));
  await seedInbox(page);
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    baseURL: testInfo.project.use.baseURL ?? "",
  });
  const plain = await context.newPage();
  await plain.goto("/inbox");
  await expect(rows(plain)).toHaveCount(20);
  const submit = plain.getByRole("button", { name: "Mark checked tasks done" });
  for (let index = 0; index < 20; index += 1) {
    await rows(plain).nth(index).locator("label").click();
  }
  await submit.click();
  await expect(rows(plain)).toHaveCount(5);
  for (let index = 0; index < 5; index += 1) {
    await rows(plain).nth(index).locator("label").click();
  }
  await submit.click();
  await expect(plain.getByText("Your Inbox is clear")).toBeVisible();
  await context.close();
}
