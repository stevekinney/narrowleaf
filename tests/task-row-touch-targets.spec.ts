import { expect, test, type Locator } from "@playwright/test";
import { signal } from "./support/held-navigation.ts";
import {
  capture,
  dataPattern,
  failWith,
  idOf,
  interceptComplete,
  openInbox,
  row,
  rows,
  tick,
  tryAgain,
} from "./support/mark-done.ts";

const minimum = 44;
const step = 2;

const longTitle =
  "Reply to the landlord about the lease renewal, the parking space and the broken dishwasher";

/**
 * The size of the area inside this row that a tap on the checkbox or its label reaches. It samples
 * the row's box and keeps the points whose topmost element is the row's checkbox or label, because
 * the label's `after` box is what makes the row the target, and a measurement of the 22 px input
 * would miss it.
 */
async function tappableArea(
  taskRow: Locator,
): Promise<{ width: number; height: number }> {
  // `elementFromPoint` only sees what is on screen.
  await taskRow.scrollIntoViewIfNeeded();
  return taskRow.evaluate((element, size) => {
    const bounds = element.getBoundingClientRect();
    const controls = [
      element.querySelector("input[type='checkbox']"),
      element.querySelector("label"),
    ];
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let y = bounds.top + 0.5; y < bounds.bottom; y += size) {
      for (let x = bounds.left + 0.5; x < bounds.right; x += size) {
        const hit = document.elementFromPoint(x, y);
        if (hit === null || !controls.includes(hit)) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    if (left === Infinity) return { width: 0, height: 0 };
    return { width: right - left + size, height: bottom - top + size };
  }, step);
}

for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test.describe(`${String(size.width)} px wide`, () => {
    test("every Inbox row is a tap target of at least 44 by 44 px, even with a one character title", async ({
      page,
    }, testInfo) => {
      await openInbox(page, testInfo);
      await page.setViewportSize(size);
      await capture(page, "a", longTitle, "ב", "Pay rent");
      await expect(rows(page)).toHaveCount(4);

      for (const taskRow of await rows(page).all()) {
        const { width, height } = await tappableArea(taskRow);
        const name = await taskRow.locator("label").innerText();
        expect(width, `${name} is wide enough`).toBeGreaterThanOrEqual(minimum);
        expect(height, `${name} is tall enough`).toBeGreaterThanOrEqual(
          minimum,
        );
      }
    });

    test("a tap at the row's corners ticks a one character task", async ({
      page,
    }, testInfo) => {
      await openInbox(page, testInfo);
      await page.setViewportSize(size);
      await capture(page, "a");
      const release = signal();
      await page.route(dataPattern, async (route) => {
        if (route.request().method() === "POST") await release.promise;
        await route.continue();
      });
      const taskRow = row(page, "a");
      const bounds = await taskRow.boundingBox();
      if (bounds === null) throw new Error("The row has no box.");
      await taskRow.click({ position: { x: 3, y: 3 } });
      await expect(page.getByRole("checkbox", { name: "a" })).toBeChecked();
      release.resolve();
      await expect(rows(page)).toHaveCount(0);
    });

    test("the Try again button is at least 44 by 44 px", async ({
      page,
    }, testInfo) => {
      await openInbox(page, testInfo);
      await page.setViewportSize(size);
      await capture(page, "a");
      const id = await idOf(page, "a");
      await interceptComplete(page, id, failWith(500));
      await tick(page, "a");
      await expect(tryAgain(page)).toBeVisible();
      const button = await tryAgain(page).boundingBox();
      if (button === null) throw new Error("Try again has no box.");
      expect(button.width).toBeGreaterThanOrEqual(minimum);
      expect(button.height).toBeGreaterThanOrEqual(minimum);
    });
  });
}
