import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";

test("an unknown path shows the 404 page", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("We couldn't find that");
  await expect(
    page.getByText("The page or task may have been completed"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Go to your Inbox" }),
  ).toHaveAttribute("href", "/inbox");
  await expect(page).toHaveTitle("We couldn't find that · Narrowleaf");
  await expect(page.locator("h1")).toBeFocused();
  await expectNoSeriousViolations(page);
});

test("the brand link is a 44 px touch target", async ({ page }) => {
  await page.goto("/no-such-page");
  const box = await page.locator("header a[href='/']").boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
});

test("the 404 page doesn't scroll sideways at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/no-such-page");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
});

test("a same-origin POST to an unknown path is a 404", async ({ page }) => {
  await page.goto("/no-such-page");
  const status = await page.evaluate(async () => {
    const response = await fetch("/no-such-page", { method: "POST" });
    return response.status;
  });
  expect(status).toBe(404);
});

test("a foreign Origin gets the 403 page", async ({ page }) => {
  const response = await page.request.post("/no-such-page", {
    headers: { Origin: "https://example.com" },
  });
  expect(response.status()).toBe(403);
  const text = (await response.text()).replaceAll("&#x27;", "'");
  expect(text).toContain("<h1");
  expect(text).toContain("That request didn't come from Narrowleaf");
});

test("a foreign Origin on a data request gets an empty 403", async ({
  page,
}) => {
  const response = await page.request.post("/no-such-page.data", {
    headers: { Origin: "https://example.com" },
  });
  expect(response.status()).toBe(403);
  expect(await response.text()).toBe("");
});
