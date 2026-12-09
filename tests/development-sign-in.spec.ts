import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { tabTo } from "./support/keyboard.ts";
import { signInAs } from "./support/sign-in.ts";
import { isSessionCookie } from "./support/session-cookie.ts";

const formPath = "/sign-in/development";

function nameField(page: Page): Locator {
  return page.locator("#development-name");
}

function submitButton(page: Page): Locator {
  return page.getByRole("button", { name: /^Sign in/ });
}

function panel(page: Page): Locator {
  return page.locator('[data-slot="authentication-panel"]');
}

function style(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

async function pixels(locator: Locator, property: string): Promise<number> {
  return Number.parseFloat(await style(locator, property));
}

async function openForm(page: Page): Promise<void> {
  await page.goto(formPath);
  await page.locator('form[data-hydrated="true"]').waitFor();
}

test("signing in lands on the Inbox and keeps the person signed in", async ({
  page,
  context,
}, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  expect(new URL(page.url()).pathname).toBe("/inbox");
  await expectNoSeriousViolations(page);
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => isSessionCookie(cookie))?.httpOnly).toBe(
    true,
  );
  await page.reload();
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/inbox");
});

test("signing out ends the session and pauses adoption until the next sign-in", async ({
  page,
  context,
}, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  const response = await page.request.post("/sign-out", {
    headers: { Origin: new URL(page.url()).origin },
  });
  const landed = new URL(response.url());
  expect(landed.pathname + landed.search).toBe("/sign-in?notice=signed-out");
  const cookies = await context.cookies();
  expect(cookies.some((cookie) => isSessionCookie(cookie))).toBe(false);
  await page.goto("/");
  expect(new URL(page.url()).pathname).toBe("/sign-in");
  await expectNoSeriousViolations(page);
  const paused = (await context.cookies()).find(
    (cookie) => cookie.name === "development-adoption-paused",
  );
  expect(paused?.expires).toBe(-1);

  await signInAs(page, uniqueDevName(testInfo));
  const after = await context.cookies();
  expect(
    after.some((cookie) => cookie.name === "development-adoption-paused"),
  ).toBe(false);
});

test("the page is accessible and has one h1 and one main", async ({ page }) => {
  await openForm(page);
  await expectNoSeriousViolations(page);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Sign in as anyone");
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page).toHaveTitle("Sign in as · Narrowleaf");
});

test("an empty name shows the error, keeps focus on the field and is accessible", async ({
  page,
}) => {
  await openForm(page);
  await nameField(page).fill("");
  await submitButton(page).click();
  await page.waitForURL(`**${formPath}?error=empty`);
  await page.locator('form[data-hydrated="true"]').waitFor();
  const field = nameField(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute(
    "aria-describedby",
    /development-name-error/,
  );
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a display name.")).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the server-rendered error page is accessible", async ({ page }) => {
  await page.goto(`${formPath}?error=empty`);
  await expectNoSeriousViolations(page);
});

test("the button follows the field", async ({ page }) => {
  await openForm(page);
  await expect(nameField(page)).toHaveValue("dev-sam");
  await expect(submitButton(page)).toHaveText("Sign in as dev-sam");
  await nameField(page).fill("dev-pat");
  await expect(submitButton(page)).toHaveText("Sign in as dev-pat");
  await nameField(page).fill("   ");
  await expect(submitButton(page)).toHaveText("Sign in");
});

test("sizes and spacing match the boards", async ({ page }, testInfo) => {
  await openForm(page);
  const desktop = testInfo.project.name === "desktop";
  const field = nameField(page);
  const height = desktop ? 44 : 48;
  expect(await pixels(field, "height")).toBeCloseTo(height, 1);
  expect(await pixels(submitButton(page), "height")).toBeCloseTo(height, 1);
  expect(await pixels(field, "font-size")).toBeCloseTo(desktop ? 14 : 16, 1);
  const label = page.locator('label[for="development-name"]');
  expect(await pixels(label, "font-size")).toBeCloseTo(desktop ? 13.33 : 14, 1);
  expect(await pixels(page.locator("h1"), "font-size")).toBeCloseTo(
    desktop ? 27.65 : 33.18,
    1,
  );
  expect(await pixels(page.locator("form"), "row-gap")).toBe(24);
  expect(await pixels(page.locator("form > div").first(), "row-gap")).toBe(8);
});

test("the desktop panel's spacing matches the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Desktop board only");
  await openForm(page);
  const container = panel(page);
  expect(await pixels(container, "padding-top")).toBe(32);
  expect(await pixels(container.locator("> div").first(), "row-gap")).toBe(12);
  const footnote = container.locator("> div").last();
  expect(await pixels(footnote, "row-gap")).toBe(10);
  expect(await pixels(footnote, "border-top-width")).toBe(1);
  expect(await pixels(footnote, "padding-top")).toBe(20);
});

test("the eyebrow shows once and the panel's border follows the size", async ({
  page,
}, testInfo) => {
  await openForm(page);
  await expect(
    page.getByText("LOCAL DEVELOPMENT ONLY").filter({ visible: true }),
  ).toHaveCount(1);
  if (testInfo.project.name === "desktop") {
    expect(await style(panel(page), "border-top-style")).toBe("dashed");
    expect(await style(panel(page), "border-top-width")).toBe("2px");
  } else {
    expect(await style(panel(page), "border-top-width")).toBe("0px");
  }
});

test("the footnote and the footer link say how to sign in otherwise", async ({
  page,
}) => {
  await openForm(page);
  await expect(page.getByText("pnpm run dev")).toBeVisible();
  const link = page.getByRole("link", { name: /^Use a passkey/ });
  await expect(link.filter({ visible: true })).toHaveAttribute(
    "href",
    "/sign-in",
  );
});

test("320 px wide has no sideways scrolling, even with a long name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openForm(page);
  const fits = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    );
  expect(await fits()).toBe(true);
  await nameField(page).fill("n".repeat(80));
  expect(await fits()).toBe(true);
});

test("the keyboard reaches the field, then the button, and Enter submits", async ({
  page,
}, testInfo) => {
  await openForm(page);
  await tabTo(page, nameField(page));
  await tabTo(page, submitButton(page));
  await nameField(page).focus();
  await nameField(page).fill(uniqueDevName(testInfo));
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname !== formPath);
});

test.describe("without JavaScript", () => {
  async function noScriptPage(
    browser: import("@playwright/test").Browser,
    baseURL: string | undefined,
  ) {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: baseURL ?? "",
    });
    return { context, page: await context.newPage() };
  }

  async function submit(page: Page, typed: string) {
    await page.goto(formPath);
    await nameField(page).fill(typed);
    await submitButton(page).click();
    await page.waitForURL((url) => url.searchParams.has("error"));
  }

  test("an empty or blank name comes back with the error and no name", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await noScriptPage(browser, baseURL);
    await submit(page, "");
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
      `${formPath}?error=empty`,
    );
    await expect(page.getByText("Enter a display name.")).toBeVisible();
    await expect(nameField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(nameField(page)).toHaveValue("");
    await expect(submitButton(page)).toHaveText("Sign in");
    // axe can't run in a context with JavaScript off ("Frame cannot run scripts"), so the same
    // server HTML is checked in a normal context in the test after this describe block.

    await submit(page, "   ");
    expect(new URL(page.url()).search).toBe("?error=empty");
    await context.close();
  });

  test("a name that is too long keeps what was typed", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await noScriptPage(browser, baseURL);
    const typed = "n".repeat(81);
    await submit(page, typed);
    await expect(page.getByText("Keep it under 80 characters.")).toBeVisible();
    await expect(nameField(page)).toHaveValue(typed);
    await context.close();
  });

  test("a valid name signs in", async ({ browser, baseURL }, testInfo) => {
    const { context, page } = await noScriptPage(browser, baseURL);
    await page.goto(formPath);
    await nameField(page).fill(uniqueDevName(testInfo));
    await submitButton(page).click();
    await page.waitForURL((url) => url.pathname === "/inbox");
    const cookies = await context.cookies();
    expect(cookies.some((cookie) => isSessionCookie(cookie))).toBe(true);
    await context.close();
  });
});
