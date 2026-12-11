import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import {
  allow,
  allowWithKeyboard,
  baseOf,
  deny,
  startConnection,
} from "./support/mcp-connection.ts";
import {
  beginAuthorization,
  closeCallbackListeners,
} from "./support/oauth-client.ts";
import { test } from "./support/two-people.ts";
import { openProfile } from "./support/profile.ts";
import { tabTo } from "./support/keyboard.ts";

test.afterEach(async () => {
  await closeCallbackListeners();
});

const disconnectButton = (page: Page, clientName: string) =>
  page.getByRole("button", { name: new RegExp(`^Disconnect ${clientName},`) });

/** Another approval for the person who is already signed in on `page`. */
async function approveAnother(
  page: Page,
  testInfo: TestInfo,
  clientName: string,
): Promise<void> {
  const authorization = await beginAuthorization(
    page.request,
    baseOf(testInfo),
    { clientName },
  );
  await page.goto(authorization.url);
  await expect(
    page.getByRole("heading", { level: 1, name: `Connect ${clientName}` }),
  ).toBeVisible();
  await allowWithKeyboard(page);
}

/** Three approvals, newest first on Profile: Cursor, Codex, Claude Code. */
async function connectThree(page: Page, testInfo: TestInfo): Promise<void> {
  await startConnection(page, testInfo, { clientName: "Claude Code" });
  await allowWithKeyboard(page);
  await approveAnother(page, testInfo, "Codex");
  await approveAnother(page, testInfo, "Cursor");
  await openProfile(page);
  await expect(
    page.getByRole("list", { name: "Connected apps" }).getByRole("listitem"),
  ).toHaveCount(3);
}

async function confirmDisconnect(
  page: Page,
  clientName: string,
): Promise<void> {
  await disconnectButton(page, clientName).click();
  const dialog = page.getByRole("alertdialog", {
    name: `Disconnect ${clientName}?`,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Disconnect" }).click();
}

const underProfile = (url: URL) => url.pathname.startsWith("/profile");

const isProfilePost = (route: Route) =>
  route.request().method() === "POST" &&
  new URL(route.request().url()).pathname.startsWith("/profile");

test("a disconnect that fails keeps the row, brings its control back and offers another try", async ({
  page,
}, testInfo) => {
  await startConnection(page, testInfo);
  await allowWithKeyboard(page);
  await openProfile(page);

  await page.route(underProfile, async (route) => {
    if (isProfilePost(route)) await route.abort();
    else await route.continue();
  });
  const control = disconnectButton(page, "Claude Code");
  await confirmDisconnect(page, "Claude Code");

  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Couldn’t disconnect. Try again." }),
  ).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await expect(control).toBeFocused();
  await expect(page.getByText("No connected apps")).toHaveCount(0);

  // The network is back: trying again disconnects.
  await page.unroute(underProfile);
  await confirmDisconnect(page, "Claude Code");
  await expect(page.getByRole("status")).toContainText("Disconnected");
  await expect(page.getByText("No connected apps")).toBeVisible();
});

test("while a disconnect is slow, the dialog says Disconnecting… and nothing in it can be pressed", async ({
  page,
}, testInfo) => {
  await connectThree(page, testInfo);
  await page.route(underProfile, async (route) => {
    if (isProfilePost(route)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  await disconnectButton(page, "Codex").click();
  const dialog = page.getByRole("alertdialog", { name: "Disconnect Codex?" });
  await dialog.getByRole("button", { name: "Disconnect" }).click();

  const pending = dialog.getByRole("button", { name: "Disconnecting…" });
  await expect(pending).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Disconnected");
});

test("while a consent is slow, Allow says Connecting… and Allow and Deny can't be pressed again", async ({
  page,
}, testInfo) => {
  await startConnection(page, testInfo);
  await page.route(
    (url) => url.pathname.startsWith("/authorize"),
    async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      await route.continue();
    },
  );
  await tabTo(page, allow(page));
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Connecting…" }),
  ).toBeDisabled();
  await expect(deny(page)).toBeDisabled();
  // The selection stays where it was while the request is held.
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await page.waitForURL(/127\.0\.0\.1:\d+\/callback/);
});

test("after a disconnect, focus goes to the next Disconnect, and to the previous one when the last row went", async ({
  page,
}, testInfo) => {
  await connectThree(page, testInfo);
  // Rows are Cursor, Codex, Claude Code. Removing the middle one moves focus to the one below it.
  await confirmDisconnect(page, "Codex");
  await expect(page.getByRole("status")).toContainText("Disconnected");
  await expect(disconnectButton(page, "Claude Code")).toBeFocused();

  // Claude Code is now last: removing it moves focus up to the one before it.
  await confirmDisconnect(page, "Claude Code");
  await expect(disconnectButton(page, "Claude Code")).toHaveCount(0);
  await expect(disconnectButton(page, "Cursor")).toBeFocused();
});
