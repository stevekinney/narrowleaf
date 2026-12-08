import type { Locator, Page } from "@playwright/test";

/** Presses Tab until the locator's element has focus, or throws after `maximumPresses`. */
export async function tabTo(
  page: Page,
  locator: Locator,
  maximumPresses = 40,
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
