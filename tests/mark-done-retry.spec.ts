import { expect, test } from "@playwright/test";
import { signal } from "./support/held-navigation.ts";
import { captureMarkDoneState } from "./support/mark-done-review.ts";
import {
  box,
  capture,
  countReads,
  dataPattern,
  failedCopy,
  failWith,
  failure,
  idOf,
  interceptComplete,
  openInbox,
  row,
  rows,
  statusRegion,
  tick,
  tryAgain,
} from "./support/mark-done.ts";

for (const status of [500, "abort"] as const) {
  test(`a ${String(status)} keeps the page, the task and the person's place, and Try again finishes it`, async ({
    page,
  }, testInfo) => {
    await openInbox(page, testInfo);
    await capture(page, "Renew passport");
    const id = await idOf(page, "Renew passport");
    const releaseFailure = signal();
    await interceptComplete(page, id, async (route) => {
      await releaseFailure.promise;
      await failWith(status)(route);
    });
    const reads = countReads(page);
    try {
      await test.step("Save pending", async () => {
        await tick(page, "Renew passport");
        const taskRow = row(page, "Renew passport");
        await expect(taskRow).toContainText("Saving…");
        await captureMarkDoneState(taskRow, "pending", testInfo);
      });
    } finally {
      releaseFailure.resolve();
    }

    await test.step("Save failed", async () => {
      await expect(failure(page)).toBeVisible();
      // A returned failure skips the automatic revalidation, so the loader doesn't run again.
      await page.waitForTimeout(300);
      expect(reads()).toBe(0);
      await expect(page.getByText(failedCopy)).toBeVisible();
      await expect(page.locator("h1")).toHaveText("Inbox");
      await expect(box(page, "Renew passport")).not.toBeChecked();
      await expect(box(page, "Renew passport")).not.toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await expect(tryAgain(page)).toBeFocused();
      await expect(rows(page)).toHaveCount(1);
      await captureMarkDoneState(failure(page), "failed", testInfo);
    });

    await test.step("Retry succeeded", async () => {
      await page.unroute(dataPattern);
      await tryAgain(page).click();
      await expect(rows(page)).toHaveCount(0);
      await expect(statusRegion(page)).toHaveText(
        "“Renew passport” moved to Done.",
      );
      await expect(page.getByText("Your Inbox is clear")).toBeVisible();
      await captureMarkDoneState(
        page.getByText("Your Inbox is clear"),
        "recovered",
        testInfo,
      );
    });
  });
}

test("a retry is pending at once, keeps focus on the box, and fails again the same way", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await capture(page, "Renew passport");
  const id = await idOf(page, "Renew passport");
  await interceptComplete(page, id, failWith(500));
  await tick(page, "Renew passport");
  await expect(failure(page)).toBeVisible();
  await page.unroute(dataPattern);

  const bodies: string[] = [];
  const gate = signal();
  await interceptComplete(page, id, async (route) => {
    bodies.push(route.request().postData() ?? "");
    await gate.promise;
    await route.fulfill({ status: 500 });
  });
  await tryAgain(page).click();

  const task = box(page, "Renew passport");
  await expect(row(page, "Renew passport")).toContainText("Saving…");
  await expect(task).toBeChecked();
  await expect(task).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(task).toBeFocused();

  gate.resolve();
  await expect(failure(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(task).not.toBeChecked();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain(`id=${id}`);
  expect(await task.getAttribute("value")).toBe(id);
});
