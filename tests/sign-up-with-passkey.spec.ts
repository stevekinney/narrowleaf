import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  addVirtualAuthenticator,
  endToEndInviteCode,
  openCreateAccount,
} from "./support/passkey.ts";
import { signInAs } from "./support/sign-in.ts";
import { isSessionCookie } from "./support/session-cookie.ts";

const inviteError = "That invite code isn't right. Check it and try again.";

const submitButton = (page: Page) =>
  page.getByRole("button", { name: /^Create a passkey/ });
const displayName = (page: Page) => page.getByLabel("Display name");
const inviteCode = (page: Page) => page.getByLabel("Invite code");
const notice = (page: Page, title: string) =>
  page.getByRole("alert").filter({ hasText: title });

async function fill(page: Page, name: string, code = endToEndInviteCode) {
  await displayName(page).fill(name);
  await inviteCode(page).fill(code);
}

async function submit(page: Page, name = "Alex", code = endToEndInviteCode) {
  await fill(page, name, code);
  await submitButton(page).click();
}

function answerFinish(page: Page, status: number, body?: unknown) {
  return page.route("**/auth/passkey/finish*", (route: Route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

function expectPath(page: Page, pathname: string) {
  return page.waitForURL((url) => url.pathname === pathname);
}

async function credentialCount(
  setup: Awaited<ReturnType<typeof addVirtualAuthenticator>>,
): Promise<number> {
  const { credentials } = await setup.session.send("WebAuthn.getCredentials", {
    authenticatorId: setup.authenticatorId,
  });
  return credentials.length;
}

async function hasSidewaysScroll(page: Page): Promise<boolean> {
  return await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

test("creates an account, signs in and ends at the Inbox", async ({ page }) => {
  const authenticator = await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await expectNoSeriousViolations(page);
  await submit(page);
  await expectPath(page, "/inbox");
  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => isSessionCookie(cookie))?.httpOnly).toBe(
    true,
  );
  expect(await credentialCount(authenticator)).toBe(1);
});

test("keeps a safe return path and drops a foreign one", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page, "/create-account?return=%2Finbox%2Fdone");
  await submit(page);
  await expectPath(page, "/inbox/done");

  await page.context().clearCookies();
  await openCreateAccount(page, "/create-account?return=%2F%2Fevil.com");
  await submit(page);
  await expectPath(page, "/inbox");
});

test("a wrong invite code keeps the typed values and focuses the code", async ({
  page,
}) => {
  const authenticator = await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await submit(page, "Alex", "wrong");
  await expect(page.getByText(inviteError)).toBeVisible();
  await expect(inviteCode(page)).toHaveAttribute("aria-invalid", "true");
  await expect(inviteCode(page)).toHaveValue("wrong");
  await expect(displayName(page)).toHaveValue("Alex");
  await expect(inviteCode(page)).toBeFocused();
  expect(await credentialCount(authenticator)).toBe(0);
  await expectNoSeriousViolations(page);
});

test("a new submit clears the old errors", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await submit(page, "Alex", "wrong");
  await expect(page.getByText(inviteError)).toBeVisible();
  await answerFinish(page, 400, { error: "verification_failed" });
  await inviteCode(page).fill(endToEndInviteCode);
  await submitButton(page).click();
  await expect(notice(page, "Account not created")).toBeVisible();
  await expect(page.getByText(inviteError)).toHaveCount(0);
  await expect(inviteCode(page)).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveCount(1);
});

test("an empty display name is asked for, and the button stays enabled", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await submit(page, "");
  await expect(page.getByText("Enter a display name.")).toBeVisible();
  await expect(displayName(page)).toHaveAttribute("aria-invalid", "true");
  await expect(displayName(page)).toBeFocused();
  await expect(submitButton(page)).toBeEnabled();
});

test("a name over 80 characters is refused", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await submit(page, "a".repeat(81));
  await expect(page.getByText("Keep it under 80 characters.")).toBeVisible();
});

test("a signed-in visitor goes to the Inbox", async ({ page }, testInfo) => {
  await signInAs(page, uniqueDevName(testInfo));
  await page.goto("/create-account");
  await expectPath(page, "/inbox");
});

test("the Sign in link keeps the return path", async ({ page }) => {
  const link = () =>
    page.getByRole("link", { name: "Sign in" }).filter({ visible: true });
  await page.goto("/create-account");
  await expect(link()).toHaveAttribute("href", "/sign-in");
  await page.goto("/create-account?return=%2Finbox%2Fdone");
  await expect(link()).toHaveAttribute(
    "href",
    "/sign-in?return=%2Finbox%2Fdone",
  );
});

test("the visible Sign in link is a 44 pixel target", async ({ page }) => {
  await page.goto("/create-account");
  const box = await page
    .getByRole("link", { name: "Sign in" })
    .filter({ visible: true })
    .boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
});

test("has its title, one heading and one main landmark", async ({ page }) => {
  await page.goto("/create-account");
  await expect(page).toHaveTitle("Create a Narrowleaf account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
});

test("a closed prompt says so and returns focus to the button", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.credentials.create = () =>
      Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await openCreateAccount(page);
  await submit(page);
  await expect(notice(page, "Account not created")).toBeVisible();
  await expect(submitButton(page)).toBeEnabled();
  await expect(submitButton(page)).toBeFocused();
  await expectNoSeriousViolations(page);
});

test("the warning notice is tinted amber, not pink", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.credentials.create = () =>
      Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await openCreateAccount(page);
  await submit(page);
  const warning = notice(page, "Account not created");
  await expect(warning).toBeVisible();
  // Painted through a canvas, so the check doesn't depend on how the browser writes the colour.
  const [red, green, blue] = await warning.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no canvas");
    context.fillStyle = getComputedStyle(element).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  });
  // Amber is warm: red over green over blue. A pink tint has more blue than green.
  expect(red).toBeGreaterThan(green ?? 0);
  expect(green).toBeGreaterThan(blue ?? 0);
  const border = await warning.evaluate(
    (element) => getComputedStyle(element).borderTopWidth,
  );
  expect(border).toBe("1px");
});

test("answers from finish become the notices the page promises", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await answerFinish(page, 400, { error: "verification_failed" });
  await submit(page);
  await expect(notice(page, "Account not created")).toBeVisible();

  await page.unroute("**/auth/passkey/finish*");
  await answerFinish(page, 400, { error: "attempt_expired" });
  await submitButton(page).click();
  await expect(notice(page, "That sign-in attempt has ended")).toBeVisible();

  await page.unroute("**/auth/passkey/finish*");
  await answerFinish(page, 503);
  await submitButton(page).click();
  const failure = notice(page, "Account not created");
  await expect(failure).toContainText("Try again.");
});

test("a 429 waits for Retry-After, then gives the button back", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await page.route("**/auth/passkey/finish*", (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "2" },
      contentType: "application/json",
      body: JSON.stringify({ error: "rate_limited", retryAfterSeconds: 2 }),
    }),
  );
  await submit(page);
  await expect(notice(page, "Too many attempts")).toBeVisible();
  await expect(submitButton(page)).toBeDisabled();
  await expect(submitButton(page)).toBeEnabled({ timeout: 5000 });
  await expect(submitButton(page)).toBeFocused();
  await expect(notice(page, "Too many attempts")).toBeVisible();
});

test("a browser without passkeys is told so and can't submit", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "PublicKeyCredential");
  });
  await page.goto("/create-account");
  await page.locator('form[data-hydrated="true"]').waitFor();
  await expect(notice(page, "This browser can't use passkeys")).toBeVisible();
  await expect(submitButton(page)).toBeDisabled();
});

test("a second submit can't start while the ceremony runs", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await page.route("**/auth/passkey/start", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await answerFinish(page, 400, { error: "verification_failed" });
  await submit(page);
  await expect(submitButton(page)).toBeDisabled();
  await expect(page.locator("form")).toHaveAttribute("aria-busy", "true");
  await expect(notice(page, "Account not created")).toBeVisible();
  await expect(submitButton(page)).toBeEnabled();
  await expect(page.locator("form")).not.toHaveAttribute("aria-busy", "true");
});

test("fits a 320 pixel screen, with an error and with a notice", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await openCreateAccount(page);
  await fill(page, "a".repeat(80), "wrong");
  expect(await hasSidewaysScroll(page)).toBe(false);
  await submitButton(page).click();
  await expect(page.getByText(inviteError)).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
  await answerFinish(page, 400, { error: "verification_failed" });
  await inviteCode(page).fill(endToEndInviteCode);
  await submitButton(page).click();
  await expect(notice(page, "Account not created")).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("draws the panel on a desktop and not on a phone", async ({
  page,
}, testInfo) => {
  await page.goto("/create-account");
  const width = await page
    .locator('[data-slot="authentication-panel"]')
    .evaluate((panel) => getComputedStyle(panel).borderTopWidth);
  expect(width).toBe(testInfo.project.name === "desktop" ? "1px" : "0px");
});

test("works from the keyboard alone", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await tabTo(page, displayName(page));
  await page.keyboard.type("Alex");
  await page.keyboard.press("Tab");
  await expect(inviteCode(page)).toBeFocused();
  await page.keyboard.type(endToEndInviteCode);
  await page.keyboard.press("Tab");
  await expect(submitButton(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(inviteCode(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expectPath(page, "/inbox");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("says passkeys need it and keeps the button off", async ({ page }) => {
    await page.goto("/create-account");
    await expect(notice(page, "Passkeys need JavaScript")).toBeVisible();
    await expect(submitButton(page)).toBeDisabled();
  });
});
