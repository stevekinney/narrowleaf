import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { unguardedOrigin } from "./support/production-build.ts";

test("a production build with the development user set answers 503", async ({
  page,
}) => {
  // `/` has no component, so its errors are raw data; the 404 route renders the error page.
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(503);
  await expect(page.locator("h1")).toHaveText("Narrowleaf is unavailable");
  await expect(page).toHaveTitle("Narrowleaf is unavailable · Narrowleaf");
  await expect(page.locator("code")).toHaveText(
    /req [0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}/,
  );
  await expectNoSeriousViolations(page);
});

test.describe("without the development user", () => {
  test.use({ baseURL: unguardedOrigin });

  test("the same build serves the home page", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).not.toBe(503);
  });
});
