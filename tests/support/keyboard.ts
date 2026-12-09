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

/**
 * Walks focus back to the skip link with Shift+Tab. The Inbox puts focus in the capture field on
 * load (a phone focuses nothing), and the header comes before it, so Tab alone never reaches the
 * header; from the skip link, Tab goes through the page from the top. With nothing focused, the
 * first Tab lands on the skip link, so walking backward from the end of the page would be wrong.
 */
export async function returnToSkipLink(
  page: Page,
  skipLink: Locator,
  maximumPresses = 40,
): Promise<void> {
  const nothingFocused = await page.evaluate(
    () => document.activeElement === document.body,
  );
  if (nothingFocused) await page.keyboard.press("Tab");
  for (let presses = 0; presses < maximumPresses; presses += 1) {
    if (await skipLink.evaluate((link) => link === document.activeElement)) {
      return;
    }
    await page.keyboard.press("Shift+Tab");
  }
  throw new Error(
    `Shift+Tab never reached ${skipLink.toString()} after ${String(maximumPresses)} presses.`,
  );
}
