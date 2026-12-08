import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";

test("a signed-out visit to / ends at /sign-in", async ({ page }) => {
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/sign-in");
  await expectNoSeriousViolations(page);
});
