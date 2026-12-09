import type { Locator, Page } from "@playwright/test";

type Key = "Tab" | "Shift+Tab";

async function pressUntilFocused(
  page: Page,
  locator: Locator,
  { key, maximumPresses }: { key: Key; maximumPresses: number },
): Promise<void> {
  const isFocused = () =>
    locator.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses <= maximumPresses; presses += 1) {
    if (await isFocused()) return;
    if (presses < maximumPresses) await page.keyboard.press(key);
  }
  throw new Error(
    `${key} never reached ${locator.toString()} after ${String(maximumPresses)} presses.`,
  );
}

/** Presses Tab until the locator's element has focus, or throws after `maximumPresses`. */
export function tabTo(
  page: Page,
  locator: Locator,
  maximumPresses = 40,
): Promise<void> {
  return pressUntilFocused(page, locator, { key: "Tab", maximumPresses });
}

/** Presses Shift+Tab until the locator's element has focus, or throws after `maximumPresses`. */
export function shiftTabTo(
  page: Page,
  locator: Locator,
  maximumPresses = 10,
): Promise<void> {
  return pressUntilFocused(page, locator, { key: "Shift+Tab", maximumPresses });
}

/**
 * Puts the keyboard at the top of the page: focus on the skip link, so the next Tab goes to what
 * comes after it. A page's own first focus (the capture field, on a precise pointer) lands
 * wherever hydration finishes, so a walk that starts from wherever focus happens to be is a race,
 * and a walk that counts presses across a long list is brittle.
 */
export async function startAtTop(page: Page): Promise<void> {
  await page.locator('a[href="#main"]').focus();
}
