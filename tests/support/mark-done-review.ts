import type { Locator, TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";

import { markDoneChapters } from "../../scripts/mark-done-review-chapters.ts";

export async function captureMarkDoneState(
  target: Locator,
  state: keyof typeof markDoneChapters,
  testInfo: TestInfo,
): Promise<void> {
  const revision: unknown = testInfo.project.metadata.markDoneReviewRevision;
  if (typeof revision !== "string") return;

  const page = target.page();
  const { title, color } = markDoneChapters[state];
  const annotation = { title, color: `rgb(${color.join(",")})` };
  await target.evaluate((element, { title, color }) => {
    document.querySelector("[data-review-chapter]")?.remove();
    const badge = document.createElement("div");
    badge.dataset.reviewChapter = "";
    badge.textContent = title;
    badge.style.cssText = `position:fixed;inset:8px auto auto 8px;z-index:2147483647;
      padding:8px 12px 8px 28px;background:#17232e;color:white;
      font:600 14px system-ui;pointer-events:none;border-radius:4px;
      background-image:linear-gradient(${color},${color});
      background-size:20px 20px;background-position:0 0;background-repeat:no-repeat`;
    document.body.append(badge);
    (element as HTMLElement).style.outline = `3px solid ${color}`;
    (element as HTMLElement).style.outlineOffset = "4px";
  }, annotation);

  try {
    await page.screenshot({ path: testInfo.outputPath(`${state}.png`) });
    if (state === "recovered") {
      await writeFile(testInfo.outputPath("revision.txt"), revision);
    }
    // The recording needs time to show each state at normal playback speed.
    await page.waitForTimeout(1100);
  } finally {
    await target.evaluate((element) => {
      (element as HTMLElement).style.removeProperty("outline");
      (element as HTMLElement).style.removeProperty("outline-offset");
      document.querySelector("[data-review-chapter]")?.remove();
    });
  }
}
