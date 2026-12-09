import { expect, type Locator, type Page } from "@playwright/test";
import { tabTo } from "./keyboard.ts";
import { box, idOf } from "./mark-done.ts";

export const meetup = "Organize a meetup";
export const venueAction = "Email the venue about dates";

/** The Inbox row's link; its accessible name ends with the task's own title. */
export function clarifyLink(page: Page, title: string): Locator {
  return page.getByRole("link", { name: `Clarify ${title}`, exact: true });
}

export function nextActionField(page: Page): Locator {
  return page.getByLabel("Next action");
}

export function saveNextAction(page: Page): Locator {
  return page.getByRole("button", { name: "Save next action" });
}

export function cancelLink(page: Page): Locator {
  return page.getByRole("link", { name: "Cancel", exact: true });
}

export function listsNavigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Lists" });
}

export function focusLink(page: Page): Locator {
  return listsNavigation(page).getByRole("link", { name: "Focus" });
}

export function focusRows(page: Page): Locator {
  return page.getByRole("list", { name: "Next actions" }).getByRole("listitem");
}

export function actionBox(page: Page, title: string): Locator {
  return page.getByRole("checkbox", { name: title, exact: true });
}

/** Ticks a Focus row by its label, which covers the row, the way a pointer does. */
export async function tickAction(page: Page, title: string): Promise<void> {
  await focusRows(page)
    .filter({ has: actionBox(page, title) })
    .locator("label")
    .click();
}

export function doneRows(page: Page): Locator {
  return page
    .getByRole("list", { name: "Completed tasks" })
    .getByRole("listitem");
}

export function originalCapture(page: Page): Locator {
  return page.locator("summary", { hasText: "Original capture" });
}

/** Opens Clarify for a captured task, writes the action and saves it: back in the Inbox. */
export async function clarifyTo(
  page: Page,
  { original, action }: { original: string; action: string },
): Promise<string> {
  const id = await idOf(page, original);
  await clarifyLink(page, original).click();
  await expect(page).toHaveURL(/\/inbox\/[0-9a-f-]+\/clarify$/);
  await nextActionField(page).fill(action);
  await saveNextAction(page).click();
  await expect(page).toHaveURL((url) => url.pathname === "/inbox");
  await expect(box(page, original)).toHaveCount(0);
  return id;
}

/** True when the page doesn't scroll sideways. */
export function fitsWidth(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
}

/** Tabs to the element and says whether the browser draws an outline on it. */
export async function outlineWhenFocused(
  page: Page,
  locator: Locator,
): Promise<string> {
  await expect(locator).toBeVisible();
  await tabTo(page, locator);
  return await locator.evaluate(
    (element) => getComputedStyle(element).outlineStyle,
  );
}
