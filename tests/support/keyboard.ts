import type { Locator, Page } from "@playwright/test";

/**
 * The most Tab presses a walk may take. A full Inbox page has 20 rows with two controls each,
 * the completion box and the Clarify link, so crossing one takes more than 40.
 */
export const defaultMaximumPresses = 100;

/** Presses Tab until the locator's element has focus, or throws after `maximumPresses`. */
export async function tabTo(
  page: Page,
  locator: Locator,
  maximumPresses = defaultMaximumPresses,
): Promise<void> {
  const isFocused = () =>
    locator.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses <= maximumPresses; presses += 1) {
    if (await isFocused()) return;
    if (presses < maximumPresses) await page.keyboard.press("Tab");
  }
  throw new Error(
    `Tab never reached ${locator.toString()} after ${String(maximumPresses)} presses.`,
  );
}
