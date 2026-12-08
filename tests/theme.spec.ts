import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";

// `/` redirects to sign in, which is the 404 page until the sign-in issue, so this file checks the
// themed 404 page directly.
const notFoundPath = "/no-such-page";
const lightBackground = "oklch(1 0 0)";
const darkBackground = "oklch(0.145 0.0192 267.96)";

/** The browser's own serialization of a colour, so the comparison never depends on its format. */
async function computedBackground(page: Page, color: string) {
  return page.evaluate((value) => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = value;
    document.body.append(probe);
    const result = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return result;
  }, color);
}

test("light theme, self-hosted fonts and no Google requests", async ({
  page,
}) => {
  const requests: string[] = [];
  const fontResponses: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (response.url().includes(".woff2")) fontResponses.push(response.url());
  });
  await page.goto(notFoundPath);
  await page.evaluate(() => document.fonts.ready);

  const heading = page.getByRole("heading", { level: 1 });
  expect(
    await heading.evaluate((node) => getComputedStyle(node).fontFamily),
  ).toContain("Source Serif 4 Variable");
  expect(
    await page
      .locator("body")
      .evaluate((node) => getComputedStyle(node).fontFamily),
  ).toContain("Space Grotesk Variable");
  expect(
    await page
      .locator("body")
      .evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toBe(await computedBackground(page, lightBackground));
  expect(
    await page.evaluate(() =>
      document.fonts.check('1em "Space Grotesk Variable"'),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      document.fonts.check('1em "Source Serif 4 Variable"'),
    ),
  ).toBe(true);
  expect(fontResponses.length).toBeGreaterThanOrEqual(2);
  for (const url of fontResponses) {
    expect(new URL(url).origin).toBe(new URL(page.url()).origin);
  }
  expect(
    requests.filter((url) => /fonts\.(googleapis|gstatic)\.com/.test(url)),
  ).toEqual([]);
  await expectNoSeriousViolations(page);
});

test("dark theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(notFoundPath);
  const body = page.locator("body");
  const background = await body.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  expect(background).toBe(await computedBackground(page, darkBackground));
  expect(background).not.toBe(await computedBackground(page, lightBackground));
  await expectNoSeriousViolations(page);
});

test("reduced motion turns transitions off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(notFoundPath);
  const button = page.getByRole("link", { name: "Go to your Inbox" });
  expect(
    await button.evaluate((node) => getComputedStyle(node).transitionDuration),
  ).toBe("0s");
});

test("the page's action meets the target size", async ({ page }, testInfo) => {
  await page.goto(notFoundPath);
  const box = await page
    .getByRole("link", { name: "Go to your Inbox" })
    .boundingBox();
  const minimum = testInfo.project.name === "phone" ? 44 : 36;
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(minimum);
});
