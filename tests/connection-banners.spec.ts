import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { uniqueDevName } from "./support/development-user.ts";
import { tabTo } from "./support/keyboard.ts";
import { reportCaptureFailure, signal } from "./support/held-navigation.ts";
import { seedInbox } from "./support/seed.ts";
import { signInAs } from "./support/sign-in.ts";

const hydratedForm = 'form[data-slot="capture-form"][data-hydrated="true"]';
const draftPrefix = "narrowleaf:capture-draft:";
const offlineBody =
  "You can read what's here. Capturing and completing will work again when you reconnect.";
const endedBody =
  "Sign in again to save. What you typed is kept on this device until you're back.";
const signInAgainPath = "/sign-in?return=%2Finbox&notice=session-ended";
const capturePattern = "**/inbox.data*";
const tooLongText =
  "Keep it under 500 characters. You can add detail when you clarify it.";

function field(page: Page): Locator {
  return page.getByLabel("Capture a task");
}

function captureButton(page: Page): Locator {
  return page.locator('form[data-slot="capture-form"]').getByRole("button");
}

function checkboxes(page: Page): Locator {
  return page.locator('input[type="checkbox"]');
}

function rows(page: Page): Locator {
  return page.getByRole("list", { name: "Inbox tasks" }).getByRole("listitem");
}

function offlineBanner(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: "You're offline" });
}

function endedBanner(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: "Your session ended" });
}

function signInAgain(page: Page): Locator {
  return page.getByRole("link", { name: "Sign in again" });
}

/** The draft keys in `localStorage`, with their values. */
function draftsIn(page: Page): Promise<Record<string, string>> {
  return page.evaluate((prefix) => {
    const found: Record<string, string> = {};
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) found[key] = localStorage.getItem(key) ?? "";
    }
    return found;
  }, draftPrefix);
}

async function openInbox(page: Page): Promise<void> {
  await page.goto("/inbox");
  await expect(page.locator(hydratedForm)).toHaveCount(1);
}

/** Signs in as a new person, optionally seeds the Inbox, and opens it. Returns the name and owner. */
async function startInbox(
  page: Page,
  testInfo: TestInfo,
  options: { seed: boolean } = { seed: false },
): Promise<{ name: string; ownerId: string }> {
  const name = uniqueDevName(testInfo);
  await signInAs(page, name);
  const ownerId = options.seed ? (await seedInbox(page)).ownerId : "";
  await openInbox(page);
  return { name, ownerId };
}

/** Revokes the session while the page stays open, then tries a capture so the `401` shows the banner. */
async function endSession(page: Page, text: string): Promise<void> {
  const response = await page.request.post("/sign-out", {
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  await field(page).fill(text);
  await captureButton(page).click();
  await expect(endedBanner(page)).toBeVisible();
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("offline", () => {
  test("shows the banner and disables Capture and the checkboxes, not the field", async ({
    page,
    context,
  }, testInfo) => {
    await startInbox(page, testInfo, { seed: true });
    await expect(checkboxes(page)).toHaveCount(20);

    await context.setOffline(true);
    // The probe: the browser agrees it's offline, so it fires `offline` on `window`.
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(offlineBanner(page)).toBeVisible();
    await expect(offlineBanner(page)).toContainText("You're offline");
    await expect(offlineBanner(page)).toContainText(offlineBody);
    await expect(captureButton(page)).toBeDisabled();
    await expect(page.locator('input[type="checkbox"]:disabled')).toHaveCount(
      20,
    );
    await expect(field(page)).toBeEnabled();
    await field(page).fill("Get quotes");
    await expect(field(page)).toHaveValue("Get quotes");
    await field(page).press("Enter");
    await expect(rows(page)).toHaveCount(20);
    await expect(field(page)).toHaveValue("Get quotes");

    await context.setOffline(false);
    await expect(offlineBanner(page)).toHaveCount(0);
    await expect(captureButton(page)).toBeEnabled();
    await expect(
      page.locator('input[type="checkbox"]:not(:disabled)'),
    ).toHaveCount(20);
  });

  test("shows the banner when the page loads offline, and the server HTML doesn't", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo, { seed: true });
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "onLine", {
        get: () => false,
        configurable: true,
      }),
    );
    await openInbox(page);
    await expect(offlineBanner(page)).toBeVisible();
    await expect(captureButton(page)).toBeDisabled();

    const html = await (await page.request.get("/inbox")).text();
    expect(html).toContain("Capture a task");
    expect(html).not.toContain(
      "Capturing and completing will work again when you reconnect.",
    );
  });
});

test.describe("session ended", () => {
  test("a 401 shows the alert, keeps the text and disables saving", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo, { seed: true });
    await endSession(page, "Get quotes for the roof");

    await expect(endedBanner(page)).toContainText("Your session ended");
    await expect(endedBanner(page)).toContainText(endedBody);
    await expect(signInAgain(page)).toHaveAttribute("href", signInAgainPath);
    await expect(page.getByText("Saving…")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(20);
    await expect(field(page)).toHaveValue("Get quotes for the roof");
    await expect(field(page)).toBeFocused();
    await expect(page.getByText("Couldn't save that")).toHaveCount(0);
    await expect(captureButton(page)).toBeDisabled();
    await expect(page.locator('input[type="checkbox"]:disabled')).toHaveCount(
      20,
    );
    await expect(offlineBanner(page)).toHaveCount(0);
  });

  test("with both at once only the alert shows", async ({
    page,
    context,
  }, testInfo) => {
    await startInbox(page, testInfo, { seed: true });
    await endSession(page, "Get quotes for the roof");

    await context.setOffline(true);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(endedBanner(page)).toBeVisible();
    await expect(page.getByText("You're offline")).toHaveCount(0);
    await context.setOffline(false);
    await expect(endedBanner(page)).toBeVisible();
    await expect(page.getByText("You're offline")).toHaveCount(0);
  });

  test("signing in again brings the text back", async ({ page }, testInfo) => {
    const { name } = await startInbox(page, testInfo);
    await endSession(page, "Get quotes for the roof");

    await signInAgain(page).click();
    await page.waitForURL(
      (url) => url.pathname + url.search === signInAgainPath,
    );
    await expectNoSeriousViolations(page);
    await signInAs(page, name);
    expect(new URL(page.url()).pathname).toBe("/inbox");
    await expect(page.locator(hydratedForm)).toHaveCount(1);
    await expect(field(page)).toHaveValue("Get quotes for the roof");
    await expect(endedBanner(page)).toHaveCount(0);
  });

  test("Sign in again works from the keyboard", async ({ page }, testInfo) => {
    await startInbox(page, testInfo);
    await endSession(page, "Get quotes for the roof");
    await tabTo(page, signInAgain(page));
    await page.keyboard.press("Enter");
    await page.waitForURL(
      (url) => url.pathname + url.search === signInAgainPath,
    );
  });
});

test.describe("drafts", () => {
  test("follow the field, and go when the capture succeeds", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo);
    await field(page).fill("Draft text");
    const saved = Object.values(await draftsIn(page));
    expect(saved).toEqual(["Draft text"]);

    await page.reload();
    await expect(page.locator(hydratedForm)).toHaveCount(1);
    await expect(field(page)).toHaveValue("Draft text");
    await field(page).fill("");
    expect(Object.keys(await draftsIn(page))).toHaveLength(0);

    await field(page).fill("Organize a meetup");
    await field(page).press("Enter");
    await expect(rows(page).first()).toContainText("Captured just now");
    expect(Object.keys(await draftsIn(page))).toHaveLength(0);
  });

  test("survive a failed capture, and a held one settles to the new text", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo);
    await page.route(capturePattern, async (route) => {
      if (route.request().method() === "POST")
        await route.fulfill({ status: 500 });
      else await route.continue();
    });
    await field(page).fill("Renew passport");
    await field(page).press("Enter");
    await expect(page.locator("#capture-error")).toContainText("Couldn't save");
    expect(Object.values(await draftsIn(page))).toEqual(["Renew passport"]);
    await page.unroute(capturePattern);

    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(capturePattern, async (route) => {
      if (route.request().method() === "POST") await gate;
      await route.continue();
    });
    await field(page).press("Enter");
    await expect(captureButton(page)).toBeDisabled();
    await field(page).fill("Second thought");
    release();
    await expect(rows(page).first()).toContainText("Captured just now");
    await expect(field(page)).toHaveValue("Second thought");
    expect(Object.values(await draftsIn(page))).toEqual(["Second thought"]);
  });

  test("come back over the limit with the error showing at once", async ({
    page,
  }, testInfo) => {
    const { ownerId } = await startInbox(page, testInfo, { seed: true });
    await page.evaluate(
      ([key, value]) => {
        localStorage.setItem(key ?? "", value ?? "");
      },
      [`${draftPrefix}${ownerId}`, "a".repeat(501)],
    );
    await page.reload();
    await expect(page.locator(hydratedForm)).toHaveCount(1);
    await expect(field(page)).toHaveValue("a".repeat(501));
    await expect(page.locator("#capture-error")).toHaveText(tooLongText);
    await expect(page.getByText("501 / 500")).toBeVisible();
    await expect(field(page)).toHaveAttribute("aria-invalid", "true");
    await expectNoSeriousViolations(page);
  });

  test("belong to one person on a shared browser", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo);
    await field(page).fill("Draft text");
    const [firstKey] = Object.keys(await draftsIn(page));
    expect(firstKey).toBeDefined();

    await page.request.post("/sign-out", {
      headers: { Origin: new URL(page.url()).origin },
    });
    await signInAs(page, uniqueDevName(testInfo));
    await openInbox(page);
    await expect(field(page)).toHaveValue("");
    expect(await draftsIn(page)).toEqual({ [firstKey ?? ""]: "Draft text" });
  });

  test("Sign out clears every draft and nothing else", async ({
    page,
  }, testInfo) => {
    await startInbox(page, testInfo);
    await field(page).fill("Draft text");
    await page.evaluate((prefix) => {
      localStorage.setItem(`${prefix}someone-else`, "Other draft");
      localStorage.setItem("narrowleaf:unrelated", "keep me");
    }, draftPrefix);
    expect(Object.keys(await draftsIn(page))).toHaveLength(2);

    await page.getByRole("button", { name: /^Account menu for / }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?notice=signed-out",
    );
    await expectNoSeriousViolations(page);
    expect(await draftsIn(page)).toEqual({});
    const unrelated = await page.evaluate(() =>
      localStorage.getItem("narrowleaf:unrelated"),
    );
    expect(unrelated).toBe("keep me");
  });

  test("a capture that fails after Sign out doesn't write the draft back", async ({
    page,
  }, testInfo) => {
    await signInAs(page, uniqueDevName(testInfo));
    const failureShown = await reportCaptureFailure(page);
    await openInbox(page);
    const captureReleased = signal();
    await page.route(capturePattern, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await captureReleased.promise;
      return route.fulfill({ status: 500 });
    });
    const signOutRequested = signal();
    const signOutReleased = signal();
    await page.route("**/sign-out", async (route) => {
      signOutRequested.resolve();
      await signOutReleased.promise;
      await route.continue();
    });
    await field(page).fill("Secret thought");
    await field(page).press("Enter");
    await expect(captureButton(page)).toBeDisabled();
    await page.getByRole("button", { name: /^Account menu for / }).click();
    // A click would wait for the held navigation to finish; the event doesn't.
    await page
      .getByRole("menuitem", { name: "Sign out" })
      .dispatchEvent("click");
    // The request goes out after the drafts were cleared, and this document is still alive.
    await signOutRequested.promise;
    captureReleased.resolve();
    await failureShown.promise;
    signOutReleased.resolve();
    await page.waitForURL(
      (url) => url.pathname + url.search === "/sign-in?notice=signed-out",
    );
    expect(await draftsIn(page)).toEqual({});
  });

  test("storage that throws doesn't break capturing", async ({
    page,
    context,
  }, testInfo) => {
    await signInAs(page, uniqueDevName(testInfo));
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      }),
    );
    await openInbox(page);
    await field(page).fill("Renew passport");
    await field(page).press("Enter");
    await expect(rows(page).first()).toContainText("Captured just now");
    await expect(rows(page).first()).toContainText("Renew passport");
    expect(errors).toEqual([]);

    // The init script is page-scoped, so a fresh page reads the origin's real storage.
    const fresh = await context.newPage();
    await fresh.goto("/inbox");
    expect(await draftsIn(fresh)).toEqual({});
  });
});

test.describe("layout", () => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ]) {
    test(`both banners fit at ${String(viewport.width)} wide`, async ({
      page,
      context,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await startInbox(page, testInfo, { seed: true });
      await context.setOffline(true);
      await expect(offlineBanner(page)).toBeVisible();
      await expectNoHorizontalScroll(page);

      await context.setOffline(false);
      await endSession(page, "Get quotes for the roof");
      await expectNoHorizontalScroll(page);
      const banner = await endedBanner(page).boundingBox();
      const link = await signInAgain(page).boundingBox();
      if (banner === null || link === null) throw new Error("No boxes.");
      expect(link.height).toBeGreaterThanOrEqual(44);
      expect(link.x).toBeGreaterThanOrEqual(banner.x);
      expect(link.y).toBeGreaterThanOrEqual(banner.y);
      expect(link.x + link.width).toBeLessThanOrEqual(banner.x + banner.width);
      expect(link.y + link.height).toBeLessThanOrEqual(
        banner.y + banner.height,
      );
    });
  }
});

test.describe("accessibility", () => {
  test("neither banner has a serious violation", async ({
    page,
    context,
  }, testInfo) => {
    await startInbox(page, testInfo, { seed: true });
    await context.setOffline(true);
    await expect(offlineBanner(page)).toBeVisible();
    await expectNoSeriousViolations(page);

    await context.setOffline(false);
    await endSession(page, "Get quotes for the roof");
    await expectNoSeriousViolations(page);
  });
});
