import type { Page } from "@playwright/test";

/** A promise somebody else resolves, for steps that have to happen in a set order. */
export function signal(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const marker = "capture-failure-message-shown";

/**
 * While a navigation is held the page can't be queried, so the page reports the capture failure
 * message itself, through the console. Call it before the Inbox loads; the promise resolves when
 * the message appears.
 */
export async function reportCaptureFailure(
  page: Page,
): Promise<{ promise: Promise<void> }> {
  const shown = signal();
  page.on("console", (message) => {
    if (message.text() === marker) shown.resolve();
  });
  await page.addInitScript((text) => {
    new MutationObserver(() => {
      const message = document.getElementById("capture-error");
      if (message?.textContent.includes("Couldn't save") === true) {
        console.log(text);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }, marker);
  return shown;
}
