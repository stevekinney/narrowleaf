import { expect, type CDPSession, type Page } from "@playwright/test";

/** The value in `applications/web/.dev.vars.end-to-end`, which the end-to-end server reads. */
export const endToEndInviteCode = "narrowleaf-end-to-end";

/**
 * Adds a Chromium virtual authenticator that holds resident keys and answers the passkey prompt on
 * its own, so a spec can create and use passkeys on `http://localhost`.
 */
export async function addVirtualAuthenticator(
  page: Page,
  options: { isUserVerified?: boolean } = {},
): Promise<{ session: CDPSession; authenticatorId: string }> {
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  const { authenticatorId } = await session.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: options.isUserVerified ?? true,
        automaticPresenceSimulation: true,
      },
    },
  );
  return { session, authenticatorId };
}

/** Goes to the create-account page and waits until the script has run and the button is ready. */
export async function openCreateAccount(
  page: Page,
  path = "/create-account",
): Promise<void> {
  await page.goto(path);
  await page.locator('form[data-hydrated="true"]').waitFor();
  await expect(
    page.getByRole("button", { name: /^Create a passkey/ }),
  ).toBeEnabled();
}

/** Creates an account through the page with the end-to-end invite code, and waits for the Inbox. */
export async function createAccount(
  page: Page,
  { displayName }: { displayName: string },
): Promise<void> {
  await openCreateAccount(page);
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Invite code").fill(endToEndInviteCode);
  await page.getByRole("button", { name: /^Create a passkey/ }).click();
  await page.waitForURL((url) => url.pathname === "/inbox");
}
