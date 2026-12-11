import { expect, type Page } from "@playwright/test";
import { uniqueDevName } from "./support/development-user.ts";
import { expectNoSeriousViolations } from "./support/accessibility.ts";
import { tabTo } from "./support/keyboard.ts";
import {
  allow,
  allowWithKeyboard,
  baseOf,
  captureBox,
  captureLabel,
  connected,
  deny,
  emptySelection,
  readBox,
  readLabel,
  startConnection,
  untick,
} from "./support/mcp-connection.ts";
import {
  beginAuthorization,
  callTool,
  callbackQuery,
  callbackAddress,
  closeCallbackListeners,
  refresh,
} from "./support/oauth-client.ts";
import { signInAs } from "./support/sign-in.ts";
import { test } from "./support/two-people.ts";
import { openProfile } from "./support/profile.ts";

test.afterEach(async () => {
  await closeCallbackListeners();
});

test("Deny sends access_denied with the state and connects nothing", async ({
  page,
}, testInfo) => {
  const authorization = await startConnection(page, testInfo);
  await expect(page).toHaveTitle("Connect Claude Code · Narrowleaf");
  await expectNoSeriousViolations(page);
  await tabTo(page, deny(page));
  await page.keyboard.press("Enter");
  await page.waitForURL(callbackAddress);
  const query = callbackQuery(page);
  expect(query.get("error")).toBe("access_denied");
  expect(query.get("state")).toBe(authorization.state);
  expect(query.get("code")).toBeNull();
  await openProfile(page);
  await expect(page.getByText("No connected apps")).toBeVisible();
});

test("a read-only approval lists and can't capture", async ({
  page,
}, testInfo) => {
  const authorization = await startConnection(page, testInfo);
  await expect(readBox(page)).toBeChecked();
  await expect(captureBox(page)).toBeChecked();
  await untick(page, captureLabel);
  const query = await allowWithKeyboard(page);
  const tokens = await connected(page, authorization, query);

  const listed = await callTool(page.request, tokens.accessToken, {
    name: "list_inbox",
    arguments: {},
  });
  expect(listed.status).toBe(200);
  expect(listed.result?.isError).toBeUndefined();
  const refused = await callTool(page.request, tokens.accessToken, {
    name: "capture_to_inbox",
    arguments: { id: crypto.randomUUID(), title: "Not allowed" },
  });
  expect(refused.result?.isError).toBe(true);
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
    status: 403,
  });

  await openProfile(page);
  const row = page.getByRole("listitem").filter({ hasText: "Claude Code" });
  await expect(row).toContainText(readLabel);
  await expect(row).not.toContainText(captureLabel);
});

test("a capture-only approval adds to the Inbox and can't read it", async ({
  page,
}, testInfo) => {
  const authorization = await startConnection(page, testInfo);
  await untick(page, readLabel);
  const query = await allowWithKeyboard(page);
  const tokens = await connected(page, authorization, query);

  const title = `From the client ${uniqueDevName(testInfo)}`;
  const added = await callTool(page.request, tokens.accessToken, {
    name: "capture_to_inbox",
    arguments: { id: crypto.randomUUID(), title },
  });
  expect(added.status).toBe(200);
  expect(added.result?.isError).toBeUndefined();
  const refused = await callTool(page.request, tokens.accessToken, {
    name: "list_inbox",
    arguments: {},
  });
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
  });

  await page.goto("/inbox");
  await expect(page.getByText(title)).toBeVisible();
});

test("Allow with nothing selected says so, keeps the page and grants nothing", async ({
  page,
}, testInfo) => {
  const authorization = await startConnection(page, testInfo);
  await untick(page, readLabel);
  await untick(page, captureLabel);
  await tabTo(page, allow(page));
  const submitted = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.startsWith("/authorize"),
  );
  await page.keyboard.press("Enter");
  expect((await submitted).status()).toBe(422);

  const message = page.getByRole("alert").filter({ hasText: emptySelection });
  await expect(message).toBeVisible();
  await expect(page).toHaveURL(/\/authorize/);
  await expect(readBox(page)).toBeFocused();
  await expect(readBox(page)).not.toBeChecked();
  await expect(captureBox(page)).not.toBeChecked();
  await expect(readBox(page)).toHaveAttribute("aria-invalid", "true");
  await expectNoSeriousViolations(page);
  await openProfileInNewPage(page);

  // The request is still live: choosing one permission and allowing connects.
  await page.keyboard.press("Space");
  await expect(readBox(page)).toBeChecked();
  await expect(captureBox(page)).not.toBeChecked();
  const query = await allowWithKeyboard(page);
  const tokens = await connected(page, authorization, query);

  // Exactly the corrected selection was granted: Read, and not Capture.
  const refused = await callTool(page.request, tokens.accessToken, {
    name: "capture_to_inbox",
    arguments: { id: crypto.randomUUID(), title: "Not allowed" },
  });
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
    status: 403,
  });
  await openProfile(page);
  const rows = page.getByRole("listitem").filter({ hasText: "Claude Code" });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(readLabel);
  await expect(rows).not.toContainText(captureLabel);
});

async function openProfileInNewPage(page: Page): Promise<void> {
  const other = await page.context().newPage();
  await other.goto("/profile");
  await expect(other.getByText("No connected apps")).toBeVisible();
  await other.close();
}

test("disconnecting from Profile ends the token and the refresh, keyboard only", async ({
  page,
}, testInfo) => {
  const authorization = await startConnection(page, testInfo);
  const query = await allowWithKeyboard(page);
  const tokens = await connected(page, authorization, query);
  const working = await callTool(page.request, tokens.accessToken, {
    name: "list_inbox",
    arguments: {},
  });
  expect(working.status).toBe(200);

  await openProfile(page);
  await expect(
    page.getByRole("heading", { level: 2, name: "Connected apps" }),
  ).toBeVisible();
  const disconnect = page.getByRole("button", {
    name: /^Disconnect Claude Code/,
  });
  await expectNoSeriousViolations(page);
  await tabTo(page, disconnect);
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("alertdialog", {
    name: "Disconnect Claude Code?",
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Approved /);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expectNoSeriousViolations(page);

  // Escape leaves everything as it was and returns focus to the control that opened it.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(disconnect).toBeFocused();
  expect(
    (
      await callTool(page.request, tokens.accessToken, {
        name: "list_inbox",
        arguments: {},
      })
    ).status,
  ).toBe(200);

  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Disconnect" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("status")).toContainText("Disconnected");
  await expect(page.getByText("No connected apps")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Connected apps" }),
  ).toBeFocused();

  const refused = await callTool(page.request, tokens.accessToken, {
    name: "list_inbox",
    arguments: {},
  });
  expect(refused.status).toBe(401);
  expect(refused.challenge).toContain('error="invalid_token"');
  const renewed = await refresh(
    page.request,
    authorization.clientId,
    tokens.refreshToken,
  );
  expect(renewed.status()).toBe(400);
  expect(((await renewed.json()) as { error: string }).error).toBe(
    "invalid_grant",
  );
});

test("another person's Profile and Disconnect cannot reach this approval", async ({
  pair,
}, testInfo) => {
  const { alex, sam } = pair;
  const baseURL = baseOf(testInfo);
  await signInAs(sam.page, sam.name);
  const authorization = await startConnection(alex.page, testInfo);
  const query = await allowWithKeyboard(alex.page);
  const tokens = await connected(alex.page, authorization, query);

  await openProfile(alex.page);
  const grantLink = await alex.page
    .getByRole("button", { name: /^Disconnect Claude Code/ })
    .evaluate((button) => button.closest("form")?.getAttribute("action") ?? "");
  const grantId = grantLink.split("/").at(-1) ?? "";
  expect(grantId).toMatch(/^[0-9a-f-]{36}$/);

  await openProfile(sam.page);
  await expect(sam.page.getByText("No connected apps")).toBeVisible();
  const confirmation = await sam.page.request.get(
    `${baseURL}/profile/connected-applications/${grantId}`,
  );
  expect(confirmation.status()).toBe(404);
  const forged = await sam.page.request.post(`${baseURL}/profile`, {
    form: { intent: "disconnect-application", grantId },
    headers: { Origin: baseURL },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(404);

  const still = await callTool(alex.page.request, tokens.accessToken, {
    name: "list_inbox",
    arguments: {},
  });
  expect(still.status).toBe(200);
});

test("a consent made in one session of a person can't be answered from another session of theirs", async ({
  pair,
}, testInfo) => {
  const { alex, sam } = pair;
  const baseURL = baseOf(testInfo);
  const name = uniqueDevName(testInfo);
  await signInAs(alex.page, name);
  const authorization = await beginAuthorization(alex.page.request, baseURL);
  await alex.page.goto(authorization.url);
  await expect(
    alex.page.getByRole("heading", { level: 1, name: /^Connect / }),
  ).toBeVisible();
  const reference = await alex.page
    .locator('input[name="reference"]')
    .getAttribute("value");
  expect(reference).not.toBeNull();

  // A second session of the same person, in another browser that also holds A's consent cookie.
  await signInAs(sam.page, name);
  const binding = (await alex.context.cookies()).filter((cookie) =>
    cookie.name.endsWith("mcp-consent"),
  );
  expect(binding).toHaveLength(1);
  await sam.context.addCookies(binding);
  for (const decision of ["allow", "deny"]) {
    const refused = await sam.page.request.post(`${baseURL}/authorize`, {
      form: { reference: reference ?? "", decision, scope: "mcp:read" },
      headers: { Origin: baseURL },
      maxRedirects: 0,
    });
    expect(refused.status()).toBe(400);
    expect(refused.headers()["location"]).toBeUndefined();
    expect(await refused.text()).toContain(
      "This connection request is no longer active. Start again in your client.",
    );
  }

  // The session that made the request can still answer it.
  const query = await allowWithKeyboard(alex.page);
  await connected(alex.page, authorization, query);

  // It really was the same person: the other session sees the approval.
  await openProfile(sam.page);
  await expect(
    sam.page.getByRole("listitem").filter({ hasText: "Claude Code" }),
  ).toHaveCount(1);
});
