import {
  expect,
  type Browser,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoSeriousViolations } from "./accessibility.ts";
import {
  addVirtualAuthenticator,
  createAccount,
  openCreateAccount,
} from "./passkey.ts";

export type VirtualAuthenticator = {
  session: CDPSession;
  authenticatorId: string;
};

export const addPasskeyButton = (page: Page): Locator =>
  page.getByRole("button", { name: /^(Add a passkey|Adding…)$/ });
export const displayNameField = (page: Page): Locator =>
  page.getByLabel("Display name");
export const saveButton = (page: Page): Locator =>
  page.getByRole("button", { name: /^(Save|Saving…|Try again)$/ });
export const statusLine = (page: Page): Locator => page.getByRole("status");
export const passkeyRows = (page: Page): Locator =>
  page.getByRole("list", { name: "Your passkeys" }).getByRole("listitem");
export const removeButtons = (page: Page): Locator =>
  page.getByRole("button", { name: "Remove passkey Passkey" });
export const accountTrigger = (page: Page): Locator =>
  page.getByRole("button", { name: /^Account menu for / });

/** A new person with one passkey on authenticator A, signed in at the Inbox. */
export async function signedUpPerson(
  page: Page,
  displayName = "Alex",
  options: { scan?: boolean } = {},
): Promise<VirtualAuthenticator> {
  const authenticator = await addVirtualAuthenticator(page);
  if (options.scan === true) {
    await openCreateAccount(page);
    await expectNoSeriousViolations(page);
  }
  await createAccount(page, { displayName });
  if (options.scan === true) await expectNoSeriousViolations(page);
  return authenticator;
}

/** Goes to Profile through the account menu, a client-side navigation that keeps the page's state. */
export async function openProfileThroughMenu(page: Page): Promise<void> {
  await accountTrigger(page).click();
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await page.waitForURL((url) => url.pathname === "/profile");
  await expect(addPasskeyButton(page)).toBeEnabled();
}

/** Loads Profile and waits until the script has run and enabled the button. */
export async function openProfile(page: Page, search = ""): Promise<void> {
  await page.goto(`/profile${search}`);
  await expect(addPasskeyButton(page)).toBeEnabled();
}

/**
 * A second virtual authenticator on the same CDP session. Chromium allows one `internal`
 * authenticator per environment ("Chrome only supports one internal authenticator per
 * environment"), so the second is a `usb` one, with the other options of the first.
 */
export async function addSecondAuthenticator(
  first: VirtualAuthenticator,
): Promise<string> {
  const { authenticatorId } = await first.session.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "usb",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );
  return authenticatorId;
}

export function setPresence(
  authenticator: VirtualAuthenticator,
  authenticatorId: string,
  enabled: boolean,
): Promise<unknown> {
  return authenticator.session.send("WebAuthn.setAutomaticPresenceSimulation", {
    authenticatorId,
    enabled,
  });
}

/** A person with two passkeys: A, then B, which created the second one while A stayed silent. */
export async function personWithTwoPasskeys(page: Page) {
  const first = await signedUpPerson(page);
  const secondId = await addSecondAuthenticator(first);
  await setPresence(first, first.authenticatorId, false);
  await openProfileThroughMenu(page);
  await addPasskeyButton(page).click();
  await expect(statusLine(page)).toHaveText("Passkey added.");
  await expect(passkeyRows(page)).toHaveCount(2);
  return { first, secondId };
}

/** Posts to `/sign-out` the way a form does, and checks where it sends the browser. */
export async function signOut(page: Page): Promise<void> {
  const response = await page.request.post("/sign-out", {
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
}

export async function hasSidewaysScroll(page: Page): Promise<boolean> {
  return await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

/** A browser context without JavaScript that holds the same session as `page`. */
export async function withoutScript(
  browser: Browser,
  page: Page,
  baseURL: string | undefined,
): Promise<Page> {
  const storageState = await page.context().storageState();
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    storageState,
    javaScriptEnabled: false,
    viewport: page.viewportSize(),
  });
  return await context.newPage();
}
