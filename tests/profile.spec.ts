import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  accountTrigger,
  addPasskeyButton,
  addSecondAuthenticator,
  displayNameField,
  hasSidewaysScroll,
  openProfile,
  openProfileThroughMenu,
  passkeyRows,
  personWithTwoPasskeys,
  removeButtons,
  saveButton,
  setPresence,
  signOut,
  signedUpPerson,
  statusLine,
  withoutScript,
} from "./support/profile.ts";

const onlyPasskeyNote =
  "This is your only passkey, so it can't be removed. Add another first.";
const alreadyHere =
  "Passkey not added. This device already has one for Narrowleaf.";
const renameFailed =
  "Couldn't save your name. What you typed is still here, so try again.";
const removeFailed = "Couldn't remove that passkey. Try again.";
const tryAgain = "Passkey not added. Try again.";
const signInButton = (page: Page) =>
  page.getByRole("button", { name: /passkey/ });

test("shows one passkey with Remove disabled and says why", async ({
  page,
}) => {
  await signedUpPerson(page, "Alex", { scan: true });
  await openProfileThroughMenu(page);
  await expect(page).toHaveTitle("Profile · Narrowleaf");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Profile");
  await expect(passkeyRows(page)).toHaveCount(1);
  await expect(passkeyRows(page).first()).toContainText(
    /Added (just now|today) · Last used (just now|today)/,
  );
  await expect(removeButtons(page)).toBeDisabled();
  await expect(page.getByText(onlyPasskeyNote)).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the name field's label is for screen readers only, and no divider separates the sections", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await expect(displayNameField(page)).toBeVisible();
  const label = await page.locator('label[for="display-name"]').boundingBox();
  expect(label?.width).toBeLessThanOrEqual(1);
  expect(label?.height).toBeLessThanOrEqual(1);
  for (const name of ["Name", "Passkeys"]) {
    const topBorder = await page
      .getByRole("region", { name })
      .evaluate((section) => getComputedStyle(section).borderTopWidth);
    expect(topBorder).toBe("0px");
  }
});

test("marks Profile as the current page in the account menu, and not the Inbox", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await accountTrigger(page).click();
  await expect(page.getByRole("menuitem", { name: "Profile" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: /^Inbox/ })).not.toHaveAttribute(
    "aria-current",
    /.*/,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("link", { name: "Skip to your profile" }),
  ).toHaveCount(1);
});

test("adds a second passkey, then removes the first and signs in with the second", async ({
  page,
}) => {
  const first = await signedUpPerson(page);
  const secondId = await addSecondAuthenticator(first);
  await setPresence(first, first.authenticatorId, false);
  await openProfileThroughMenu(page);

  await addPasskeyButton(page).click();
  await expect(statusLine(page)).toHaveText("Passkey added.");
  await expect(passkeyRows(page)).toHaveCount(2);
  await expect(passkeyRows(page).nth(1)).toContainText(
    /Added (just now|today)/,
  );
  await expect(passkeyRows(page).nth(1)).toContainText("Not used yet");
  await expect(removeButtons(page).first()).toBeEnabled();
  await expect(removeButtons(page).last()).toBeEnabled();
  await expect(addPasskeyButton(page)).toBeFocused();
  await expectNoSeriousViolations(page);

  await removeButtons(page).first().click();
  await expect(statusLine(page)).toHaveText("Removed passkey “Passkey”.");
  await expect(passkeyRows(page)).toHaveCount(1);
  await expect(addPasskeyButton(page)).toBeFocused();

  await signOut(page);
  await page.goto("/sign-in");
  await expect(signInButton(page)).toBeEnabled();
  await setPresence(first, secondId, false);
  await setPresence(first, first.authenticatorId, true);
  await signInButton(page).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "We don’t recognize that passkey" }),
  ).toBeVisible();
  await expectNoSeriousViolations(page);

  await setPresence(first, first.authenticatorId, false);
  await setPresence(first, secondId, true);
  await signInButton(page).click();
  await page.waitForURL((url) => url.pathname === "/inbox");
  await expectNoSeriousViolations(page);
});

test("a refused prompt shows the failure, keeps the button and adds no row", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await page.evaluate(() => {
    navigator.credentials.create = () =>
      Promise.reject(new DOMException("blocked", "NotAllowedError"));
  });
  await addPasskeyButton(page).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Passkey not added. Try again." }),
  ).toBeVisible();
  await expect(addPasskeyButton(page)).toHaveText("Add a passkey");
  await expect(addPasskeyButton(page)).toBeEnabled();
  await expect(addPasskeyButton(page)).toBeFocused();
  await expect(passkeyRows(page)).toHaveCount(1);
  await expectNoSeriousViolations(page);
});

test("a device that already has the passkey is told so", async ({ page }) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await addPasskeyButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(alreadyHere);
  await expect(passkeyRows(page)).toHaveCount(1);
  await expectNoSeriousViolations(page);
});

test("a rate-limited start keeps the button off for the time it was told, then gives it back", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await page.route("**/profile/passkeys/start", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ error: "rate-limited", retryAfterSeconds: 2 }),
    }),
  );
  await addPasskeyButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(tryAgain);
  await expect(addPasskeyButton(page)).toHaveAttribute("aria-disabled", "true");
  await expectNoSeriousViolations(page);
  await expect(addPasskeyButton(page)).not.toHaveAttribute(
    "aria-disabled",
    "true",
    { timeout: 5000 },
  );
  await expect(addPasskeyButton(page)).toHaveText("Add a passkey");
});

test("a finish that fails for any other reason says to try again", async ({
  page,
}) => {
  const first = await signedUpPerson(page);
  await addSecondAuthenticator(first);
  await setPresence(first, first.authenticatorId, false);
  await openProfileThroughMenu(page);
  await page.route("**/profile/passkeys/finish", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "verification_failed" }),
    }),
  );
  await addPasskeyButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(tryAgain);
  await expect(passkeyRows(page)).toHaveCount(1);
  await expectNoSeriousViolations(page);
});

test("an ended session goes to sign in and back to Profile", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await signOut(page);
  await addPasskeyButton(page).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/sign-in" &&
      url.searchParams.get("return") === "/profile" &&
      url.searchParams.get("notice") === "session-ended",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Your session ended" }),
  ).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("opening a status link directly moves no focus", async ({ page }) => {
  await signedUpPerson(page);
  await openProfile(page, "?status=name-saved");
  await expect(statusLine(page)).toHaveText("Name saved.");
  await expect(displayNameField(page)).not.toBeFocused();
  await expect(addPasskeyButton(page)).not.toBeFocused();
});

test("a stale second tab can't remove the last passkey", async ({ page }) => {
  await personWithTwoPasskeys(page);
  const second = await page.context().newPage();
  await openProfile(second);
  await expect(passkeyRows(second)).toHaveCount(2);

  await removeButtons(page).first().click();
  await expect(statusLine(page)).toHaveText("Removed passkey “Passkey”.");

  await removeButtons(second).last().click();
  await expect(statusLine(second)).toHaveText(
    "That's your only passkey, so it stays.",
  );
  await expect(passkeyRows(second)).toHaveCount(1);
  await expect(addPasskeyButton(second)).toBeFocused();
  await expectNoSeriousViolations(second);
});

test("renames, and speaks the errors", async ({ page }) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  await displayNameField(page).fill("Alexandra");
  await saveButton(page).click();
  await expect(statusLine(page)).toHaveText("Name saved.");
  await expect(accountTrigger(page)).toHaveAccessibleName(
    "Account menu for Alexandra",
  );
  await expect(accountTrigger(page).locator("[data-initial]")).toHaveAttribute(
    "data-initial",
    "A",
  );
  await expect(displayNameField(page)).toBeFocused();
  await expect(saveButton(page)).toBeDisabled();

  await displayNameField(page).fill("");
  await saveButton(page).click();
  await expect(page.getByText("Enter a display name.")).toBeVisible();
  // `Name saved.` from the last save is gone: the next action replaced it.
  await expect(statusLine(page)).toHaveText("");
  await expect(displayNameField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(displayNameField(page)).toHaveValue("");
  await expect(displayNameField(page)).toBeFocused();
  await expectNoSeriousViolations(page);

  const tooLong = "b".repeat(81);
  await displayNameField(page).fill(tooLong);
  await saveButton(page).click();
  await expect(page.getByText("Keep it under 80 characters.")).toBeVisible();
  await expect(displayNameField(page)).toHaveValue(tooLong);
});

test("a rename that fails keeps Profile and the typed name, and Try again saves it", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  const failing = (route: Route) =>
    route.request().method() === "POST" ? route.abort() : route.continue();
  await page.route("**/profile.data*", failing);
  await displayNameField(page).fill("Alexandra");
  await saveButton(page).click();

  await expect(
    page.getByRole("alert").filter({ hasText: renameFailed }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Profile");
  await expect(displayNameField(page)).toHaveValue("Alexandra");
  await expect(displayNameField(page)).toBeFocused();
  await expect(displayNameField(page)).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(saveButton(page)).toHaveText("Try again");
  await expect(saveButton(page)).toBeEnabled();
  await expectNoSeriousViolations(page);

  await page.unroute("**/profile.data*", failing);
  await saveButton(page).click();
  await expect(statusLine(page)).toHaveText("Name saved.");
  await expect(accountTrigger(page)).toHaveAccessibleName(
    "Account menu for Alexandra",
  );
  await expect(saveButton(page)).toHaveText("Save");
});

test("a removal that fails keeps every row, and Remove tries again", async ({
  page,
}) => {
  await personWithTwoPasskeys(page);
  const failing = (route: Route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, body: "Internal Server Error" })
      : route.continue();
  await page.route("**/profile.data*", failing);
  await removeButtons(page).first().click();

  await expect(
    page.getByRole("alert").filter({ hasText: removeFailed }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Profile");
  await expect(passkeyRows(page)).toHaveCount(2);
  await expect(removeButtons(page).first()).toBeEnabled();
  await expectNoSeriousViolations(page);

  await page.unroute("**/profile.data*", failing);
  await removeButtons(page).first().click();
  await expect(statusLine(page)).toHaveText("Removed passkey “Passkey”.");
  await expect(passkeyRows(page)).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a slow save reads Saving… and a second click sends no second request", async ({
  page,
}) => {
  await signedUpPerson(page);
  await openProfileThroughMenu(page);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/profile")) {
      posts.push(new URL(request.url()).pathname);
    }
  });
  // The request is held until the axe scan of the pending state is done, not for a fixed second.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/profile.data*", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await displayNameField(page).fill("Blair");
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText("Saving…");
  await saveButton(page).click({ force: true });
  await expectNoSeriousViolations(page);
  release();
  await expect(statusLine(page)).toHaveText("Name saved.");
  expect(posts).toEqual(["/profile.data"]);
});

test("a browser without passkeys is told so and can't add one", async ({
  page,
}) => {
  await signedUpPerson(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "PublicKeyCredential");
  });
  await page.goto("/profile");
  await expect(
    page.getByText("This browser can't create passkeys."),
  ).toBeVisible();
  await expect(addPasskeyButton(page)).toBeDisabled();
  await expectNoSeriousViolations(page);
});

test("fits a 320 pixel screen with an 80 character name", async ({ page }) => {
  await signedUpPerson(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await openProfileThroughMenu(page);
  await displayNameField(page).fill("n".repeat(80));
  await saveButton(page).click();
  await expect(statusLine(page)).toHaveText("Name saved.");
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test("works from the keyboard in order", async ({ page }) => {
  await personWithTwoPasskeys(page);
  await displayNameField(page).fill("Alexandra");
  await tabTo(page, displayNameField(page));
  await tabTo(page, saveButton(page));
  await tabTo(page, removeButtons(page).nth(0));
  await tabTo(page, removeButtons(page).nth(1));
  await tabTo(page, addPasskeyButton(page));
});

test.describe("without JavaScript", () => {
  test("renames through the form and shows the status", async ({
    page,
    browser,
    baseURL,
  }) => {
    await signedUpPerson(page);
    const plain = await withoutScript(browser, page, baseURL);
    await plain.goto("/profile");
    await expect(addPasskeyButton(plain)).toBeDisabled();
    // Playwright's text engine skips `<noscript>`, so this goes by the id the button points at.
    await expect(plain.locator("#add-passkey-note")).toHaveText(
      "Turn JavaScript on to add a passkey.",
    );
    await expect(addPasskeyButton(plain)).toHaveAttribute(
      "aria-describedby",
      "add-passkey-note",
    );

    await saveButton(plain).click();
    await expect(statusLine(plain)).toHaveText("Name saved.");

    await displayNameField(plain).fill("");
    await saveButton(plain).click();
    await expect(plain.getByText("Enter a display name.")).toBeVisible();
    await expect(displayNameField(plain)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(displayNameField(plain)).toBeFocused();

    await displayNameField(plain).fill("Casey");
    await saveButton(plain).click();
    await expect(statusLine(plain)).toHaveText("Name saved.");
    await expect(displayNameField(plain)).toHaveValue("Casey");
    await plain.context().close();
  });

  test("removes a passkey through the form", async ({
    page,
    browser,
    baseURL,
  }) => {
    await personWithTwoPasskeys(page);
    const plain = await withoutScript(browser, page, baseURL);
    await plain.goto("/profile");
    await expect(passkeyRows(plain)).toHaveCount(2);
    await removeButtons(plain).first().click();
    await expect(statusLine(plain)).toHaveText("Removed passkey “Passkey”.");
    await expect(passkeyRows(plain)).toHaveCount(1);
    await expect(removeButtons(plain)).toBeDisabled();
    await plain.context().close();
  });
});
