import {
  expect,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";
import { uniqueDevName } from "./development-user.ts";
import { seedInbox } from "./seed.ts";
import { signInAs } from "./sign-in.ts";

export const hydratedForm =
  'form[data-slot="capture-form"][data-hydrated="true"]';
export const dataPattern = "**/inbox.data*";
export const failedCopy = "Couldn't mark this done. Nothing changed.";

export function rows(page: Page): Locator {
  return page.getByRole("list", { name: "Inbox tasks" }).getByRole("listitem");
}

/** The checkbox for the task with this title. */
export function box(page: Page, title: string): Locator {
  return page.getByRole("checkbox", { name: title, exact: true });
}

export function row(page: Page, title: string): Locator {
  return rows(page).filter({ has: box(page, title) });
}

/**
 * Ticks a task the way a person does, by clicking its title. The label's `after` box covers the
 * whole row, so Playwright refuses a direct click on the checkbox: the label "intercepts pointer
 * events". It's still a `click()` and never `check()`, because the box is controlled.
 */
export async function tick(page: Page, title: string): Promise<void> {
  await row(page, title).locator("label").click();
}

/** A row's own failure block: the connection banners are alerts too. */
export function failure(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: failedCopy });
}

export function tryAgain(page: Page): Locator {
  return page.getByRole("button", { name: "Try again" });
}

export function statusRegion(page: Page): Locator {
  return page.getByRole("status");
}

/** Signs in as a new person and opens the Inbox once the capture form has hydrated. */
export async function openInbox(
  page: Page,
  testInfo: TestInfo,
  options: { seed?: boolean } = {},
): Promise<void> {
  await signInAs(page, uniqueDevName(testInfo));
  if (options.seed === true) await seedInbox(page);
  await page.goto("/inbox");
  await expect(page.locator(hydratedForm)).toHaveCount(1);
}

/** Captures the titles in order, so they list newest first. */
export async function capture(page: Page, ...titles: string[]): Promise<void> {
  const field = page.getByLabel("Capture a task");
  for (const title of titles) {
    await field.fill(title);
    await field.press("Enter");
    await expect(box(page, title)).toBeVisible();
    await expect(row(page, title)).toContainText("Captured just now");
  }
}

export async function idOf(page: Page, title: string): Promise<string> {
  const value = await box(page, title).getAttribute("value");
  if (value === null) throw new Error(`${title} has no id.`);
  return value;
}

export function isCompleteFor(route: Route, id: string): boolean {
  const request = route.request();
  return (
    request.method() === "POST" &&
    request.postData()?.includes(`id=${id}`) === true
  );
}

/** Sends this task's complete `POST` through `handle` and everything else on to the server. */
export async function interceptComplete(
  page: Page,
  id: string,
  handle: (route: Route, attempt: number) => Promise<void>,
): Promise<void> {
  let attempt = 0;
  await page.route(dataPattern, async (route) => {
    if (!isCompleteFor(route, id)) {
      await route.continue();
      return;
    }
    attempt += 1;
    await handle(route, attempt);
  });
}

export function failWith(status: number | "abort") {
  return async (route: Route): Promise<void> => {
    if (status === "abort") await route.abort();
    else await route.fulfill({ status });
  };
}

/** Counts the `GET`s of the Inbox's data from now on: the loader running again. */
export function countReads(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    // Only requests that run the Inbox route's own loader count: with a `clientLoader` on the
    // route, React Router asks for the layout's data in a request of its own, and the live
    // refresh's reads (documentation/decisions/0036) are not this test's reads.
    const url = request.url();
    if (
      request.method() === "GET" &&
      url.includes("/inbox.data") &&
      url.includes("routes%2Finbox") &&
      !url.includes("live-refresh=1")
    ) {
      count += 1;
    }
  });
  return () => count;
}

/** Counts the `POST`s that carry this id. */
export function countCompletes(page: Page, id: string): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.postData()?.includes(`id=${id}`) === true
    ) {
      count += 1;
    }
  });
  return () => count;
}
