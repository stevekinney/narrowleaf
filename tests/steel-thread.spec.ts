import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import {
  box,
  capture,
  hydratedForm,
  openInbox,
  rows,
  statusRegion,
  tick,
} from "./support/mark-done.ts";

test("capture a task, mark it done and find it under Today on the Done page", async ({
  page,
}, testInfo) => {
  await openInbox(page, testInfo);
  await expectNoSeriousViolations(page);
  await capture(page, "Organize a meetup");

  await page.reload();
  await expect(page.locator(hydratedForm)).toHaveCount(1);
  await expect(box(page, "Organize a meetup")).toBeVisible();
  await tick(page, "Organize a meetup");

  await expect(statusRegion(page)).toHaveText(
    "“Organize a meetup” moved to Done.",
  );
  await expect(rows(page)).toHaveCount(0);
  await expect(box(page, "Organize a meetup")).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Show tasks" })
    .getByRole("link", { name: "Done" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/inbox/done");
  await expect(
    page.getByRole("heading", { level: 2, name: "Today" }),
  ).toBeVisible();
  const finished = page
    .getByRole("region", { name: "Today" })
    .getByRole("listitem")
    .filter({ hasText: "Organize a meetup" });
  await expect(finished).toHaveCount(1);
  await expect(finished.getByText(/^Completed at /)).toHaveText(
    /^Completed at \d{1,2}:\d{2} (AM|PM)$/,
  );
  await expectNoSeriousViolations(page);
});
