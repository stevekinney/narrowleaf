import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  addVirtualAuthenticator,
  createAccount,
  openCreateAccount,
} from "./support/passkey.ts";
import { isSessionCookie } from "./support/session-cookie.ts";

const footnote = "You'll go back to the page you were on after you sign in.";
const anyNotice = '[role="status"], [role="alert"]';

const signInButton = (page: Page) => page.getByRole("button");
const notice = (page: Page, role: "status" | "alert", title: string) =>
  page.getByRole(role).filter({ hasText: title });
const visibleNotices = (page: Page) =>
  page.locator(anyNotice).filter({ visible: true });

const cancelledTitle = "Sign-in didn’t finish";
const noPasskeyTitle = "We don’t recognize that passkey";
const expiredTitle = "That sign-in attempt has ended";
const rateLimitedTitle = "Too many attempts";

/** Opens the page and waits for the script to enable the button. */
async function openSignIn(page: Page, path = "/sign-in"): Promise<void> {
  await page.goto(path);
  await expect(signInButton(page)).toBeEnabled();
}

/** Posts to `/sign-out` the way a form does, checks where it sends the browser, and clears the cookie jar. */
async function signOut(page: Page): Promise<void> {
  const response = await page.request.post("/sign-out", {
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  expect(response.headers().location).toBe("/sign-in?notice=signed-out");
}

/** A new person with a passkey on the page's virtual authenticator, signed out and on `path`. */
async function signedOutPerson(
  page: Page,
  displayName: string,
  path = "/sign-in?notice=signed-out",
): Promise<void> {
  await addVirtualAuthenticator(page);
  await openCreateAccount(page);
  await expectNoSeriousViolations(page);
  await createAccount(page, { displayName });
  await signOut(page);
  await openSignIn(page, path);
}

function answerFinish(
  page: Page,
  answer: { status: number; body: string; headers?: Record<string, string> },
) {
  return page.route("**/auth/passkey/finish**", (route) =>
    route.fulfill(answer),
  );
}

function answerStart(
  page: Page,
  status: number,
  headers: Record<string, string> = {},
) {
  return page.route("**/auth/passkey/start", (route) =>
    route.fulfill({ status, body: "", headers }),
  );
}

const closedPrompt = () => {
  navigator.credentials.get = () =>
    Promise.reject(new DOMException("blocked", "NotAllowedError"));
};

function pathOf(page: Page): string {
  return new URL(page.url()).pathname;
}

async function sessionUserId(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => isSessionCookie(cookie));
  const userId = session?.value.split(".")[0];
  if (userId === undefined) throw new Error("no session cookie");
  return userId;
}

async function hasSidewaysScroll(page: Page): Promise<boolean> {
  return await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

test("signs out and back in with the passkey, ending at the Inbox", async ({
  page,
}) => {
  await signedOutPerson(page, "Alex");
  await expect(notice(page, "status", "You're signed out")).toBeVisible();
  await expectNoSeriousViolations(page);
  await signInButton(page).click();
  await page.waitForURL((url) => url.pathname === "/inbox");
  const cookies = await page.context().cookies();
  expect(cookies.some((cookie) => isSessionCookie(cookie))).toBe(true);
  await expectNoSeriousViolations(page);
});

test("keeps a safe return path and drops a foreign one", async ({ page }) => {
  const footnotes = () => page.getByText(footnote).filter({ visible: true });
  const createLink = () =>
    page.getByRole("link", { name: "Create an account" }).filter({
      visible: true,
    });
  await signedOutPerson(page, "Alex", "/sign-in?return=%2Finbox%2Fdone");
  await expect(footnotes()).toHaveCount(1);
  await expect(createLink()).toHaveAttribute(
    "href",
    "/create-account?return=%2Finbox%2Fdone",
  );
  await expectNoSeriousViolations(page);
  await signInButton(page).click();
  await page.waitForURL((url) => url.pathname === "/inbox/done");
  await expectNoSeriousViolations(page);

  await signOut(page);
  await openSignIn(page, "/sign-in?return=%2F%2Fevil.com");
  await expect(footnotes()).toHaveCount(0);
  await signInButton(page).click();
  await page.waitForURL((url) => url.pathname === "/inbox");
  await expectNoSeriousViolations(page);

  await signOut(page);
  await openSignIn(page);
  await expect(footnotes()).toHaveCount(0);
  await expect(createLink()).toHaveAttribute("href", "/create-account");
});

test("a signed-in visitor goes to the return path", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await createAccount(page, { displayName: "Alex" });
  await page.goto("/sign-in?return=%2Finbox%2Fdone");
  expect(pathOf(page)).toBe("/inbox/done");
  await expectNoSeriousViolations(page);
});

test("shows the in-flight state and starts only one attempt", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  let starts = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/auth/passkey/start") starts += 1;
  });
  await page.route("**/auth/passkey/start", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await openSignIn(page, "/sign-in?notice=signed-out");
  await expect(notice(page, "status", "You're signed out")).toBeVisible();
  const button = signInButton(page);
  await button.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button).toHaveText("Signing in…");
  await expect(visibleNotices(page)).toHaveCount(0);
  await button.click({ force: true });
  await page.waitForTimeout(300);
  expect(starts).toBe(1);
});

test("a closed prompt shows the cancelled notice and a Try again button", async ({
  page,
}) => {
  await page.addInitScript(closedPrompt);
  await openSignIn(page);
  await signInButton(page).click();
  await expect(notice(page, "alert", cancelledTitle)).toBeVisible();
  await expect(signInButton(page)).toHaveText("Try again with a passkey");
  await expect(signInButton(page)).toBeEnabled();
});

const finishFailures = [
  {
    name: "unknown_credential",
    status: 400,
    body: '{"error":"unknown_credential"}',
    title: noPasskeyTitle,
    label: "Sign in with a passkey",
  },
  {
    name: "attempt_expired",
    status: 400,
    body: '{"error":"attempt_expired"}',
    title: expiredTitle,
    label: "Try again with a passkey",
  },
  {
    name: "a 500 with a text body",
    status: 500,
    body: "Internal Server Error",
    title: cancelledTitle,
    label: "Try again with a passkey",
  },
];

for (const failure of finishFailures) {
  test(`finish answering ${failure.name} shows its notice`, async ({
    page,
  }) => {
    await signedOutPerson(page, "Alex");
    await answerFinish(page, failure);
    await signInButton(page).click();
    await expect(notice(page, "alert", failure.title)).toBeVisible();
    await expect(signInButton(page)).toHaveText(failure.label);
    await expect(signInButton(page)).toBeEnabled();
  });
}

test("finish answering 429 waits for Retry-After, then gives the button back", async ({
  page,
}) => {
  await signedOutPerson(page, "Alex");
  await answerFinish(page, {
    status: 429,
    body: "{}",
    headers: { "Retry-After": "2" },
  });
  await signInButton(page).click();
  await expect(notice(page, "alert", rateLimitedTitle)).toBeVisible();
  await expect(signInButton(page)).toBeDisabled();
  await expect(signInButton(page)).toHaveText("Sign in with a passkey");
  await expect(signInButton(page)).toBeEnabled({ timeout: 5000 });
  await expect(notice(page, "alert", rateLimitedTitle)).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
});

test("a Retry-After that isn't a number waits the default minute", async ({
  page,
}) => {
  await signedOutPerson(page, "Alex");
  await answerFinish(page, {
    status: 429,
    body: "{}",
    headers: { "Retry-After": "soon" },
  });
  await signInButton(page).click();
  await expect(notice(page, "alert", rateLimitedTitle)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(signInButton(page)).toBeDisabled();
});

test("start answering 429 waits for Retry-After, then gives the button back", async ({
  page,
}) => {
  await answerStart(page, 429, { "Retry-After": "2" });
  await openSignIn(page);
  await signInButton(page).click();
  await expect(notice(page, "alert", rateLimitedTitle)).toBeVisible();
  await expect(signInButton(page)).toBeDisabled();
  await expect(signInButton(page)).toBeEnabled({ timeout: 5000 });
  await expect(signInButton(page)).toBeFocused();
});

test("start answering 500 shows the cancelled notice and focuses the button", async ({
  page,
}) => {
  await answerStart(page, 500);
  await openSignIn(page);
  await signInButton(page).click();
  await expect(notice(page, "alert", cancelledTitle)).toBeVisible();
  await expect(signInButton(page)).toHaveText("Try again with a passkey");
  await expect(signInButton(page)).toBeEnabled();
  await expect(signInButton(page)).toBeFocused();
});

test.describe("a browser without passkeys", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, "PublicKeyCredential");
    });
  });

  test("is told so on load and can't sign in", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(
      notice(page, "alert", "This browser can't use passkeys"),
    ).toBeVisible();
    await expect(signInButton(page)).toBeDisabled();
  });

  test("replaces the signed-out notice", async ({ page }) => {
    await page.goto("/sign-in?notice=signed-out");
    await expect(
      notice(page, "alert", "This browser can't use passkeys"),
    ).toBeVisible();
    await expect(notice(page, "status", "You're signed out")).toHaveCount(0);
    await expect(signInButton(page)).toBeDisabled();
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("says passkeys need it and keeps the button off", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(
      notice(page, "alert", "Passkeys need JavaScript"),
    ).toBeVisible();
    await expect(signInButton(page)).toBeDisabled();
  });

  test("shows only that notice, even with a query notice", async ({ page }) => {
    await page.goto("/sign-in?notice=signed-out");
    await expect(visibleNotices(page)).toHaveCount(1);
    await expect(visibleNotices(page)).toContainText(
      "Passkeys need JavaScript",
    );
  });
});

test("shows the session-ended notice, and nothing for an unknown one", async ({
  page,
}) => {
  await page.goto("/sign-in?notice=session-ended");
  await expect(notice(page, "status", "Your session ended")).toBeVisible();
  await page.goto("/sign-in?notice=other");
  await expect(signInButton(page)).toBeEnabled();
  await expect(visibleNotices(page)).toHaveCount(0);
});

test("has its title, one heading and one main landmark", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page).toHaveTitle("Sign in to Narrowleaf");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expectNoSeriousViolations(page);
});

test("has no serious violations with any notice showing", async ({ page }) => {
  for (const path of [
    "/sign-in?notice=signed-out",
    "/sign-in?notice=session-ended",
  ]) {
    await page.goto(path);
    await expect(visibleNotices(page)).toHaveCount(1);
    await expectNoSeriousViolations(page);
  }

  await signedOutPerson(page, "Alex");
  const answers = [
    { status: 400, body: '{"error":"unknown_credential"}' },
    { status: 400, body: '{"error":"attempt_expired"}' },
    { status: 429, body: "{}" },
    { status: 500, body: "" },
  ];
  for (const answer of answers) {
    await page.goto("/sign-in");
    await expect(signInButton(page)).toBeEnabled();
    await answerFinish(page, answer);
    await signInButton(page).click();
    await expect(visibleNotices(page)).toHaveCount(1);
    await expectNoSeriousViolations(page);
    await page.unroute("**/auth/passkey/finish**");
  }
});

test("the unsupported notice has no serious violations", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "PublicKeyCredential");
  });
  await page.goto("/sign-in");
  await expect(visibleNotices(page)).toHaveCount(1);
  await expectNoSeriousViolations(page);
});

test("fits a 320 pixel screen with the longest notice showing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(closedPrompt);
  await openSignIn(page, "/sign-in?return=%2Finbox%2Fdone");
  expect(await hasSidewaysScroll(page)).toBe(false);
  await signInButton(page).click();
  await expect(notice(page, "alert", cancelledTitle)).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("works from the keyboard, and a failure returns focus to the button", async ({
  page,
}) => {
  await signedOutPerson(page, "Alex");
  await answerFinish(page, {
    status: 400,
    body: '{"error":"attempt_expired"}',
  });
  await tabTo(page, signInButton(page));
  await page.keyboard.press("Enter");
  await expect(notice(page, "alert", expiredTitle)).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
});

test("two people on two browsers each get their own session", async ({
  page,
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error("no baseURL");
  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await addVirtualAuthenticator(page);
  await addVirtualAuthenticator(otherPage);
  await createAccount(page, { displayName: "Alex" });
  await createAccount(otherPage, { displayName: "Blair" });
  const alex = await sessionUserId(page);
  const blair = await sessionUserId(otherPage);
  expect(alex).not.toBe(blair);

  const people = [
    { current: page, name: "Alex", userId: alex },
    { current: otherPage, name: "Blair", userId: blair },
  ];
  for (const { current, name, userId } of people) {
    await signOut(current);
    await openSignIn(current);
    const finished = current.waitForResponse(
      (response) => new URL(response.url()).pathname === "/auth/passkey/finish",
    );
    await signInButton(current).click();
    expect((await finished).status()).toBe(200);
    await current.waitForURL((url) => url.pathname === "/inbox");
    expect(await sessionUserId(current)).toBe(userId);
    await expect(
      current.getByRole("button", { name: `Account menu for ${name}` }),
    ).toBeVisible();
  }
  await other.close();
});
