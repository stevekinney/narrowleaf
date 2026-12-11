import { expect, type Page, type TestInfo } from "@playwright/test";
import { uniqueDevName } from "./development-user.ts";
import { tabTo } from "./keyboard.ts";
import {
  beginAuthorization,
  callbackQuery,
  exchangeCode,
  callbackAddress,
  type Authorization,
} from "./oauth-client.ts";
import { signInAs } from "./sign-in.ts";

// What the MCP specs share: the consent screen's locators and a person connecting a client by keyboard.

export const readLabel = "Read your Inbox";
export const captureLabel = "Add items to your Inbox";
export const emptySelection = "Select at least one permission.";

export const readBox = (page: Page) =>
  page.getByRole("checkbox", { name: readLabel });
export const captureBox = (page: Page) =>
  page.getByRole("checkbox", { name: captureLabel });
export const allow = (page: Page) =>
  page.getByRole("button", { name: "Allow" });
export const deny = (page: Page) => page.getByRole("button", { name: "Deny" });

export function baseOf(testInfo: TestInfo): string {
  const baseURL = testInfo.project.use.baseURL;
  if (baseURL === undefined) throw new Error("There is no base URL.");
  return baseURL;
}

/** Signs a new person in and sends them through the client's authorization request. */
export async function startConnection(
  page: Page,
  testInfo: TestInfo,
  options: { clientName?: string; scope?: string } = {},
): Promise<Authorization> {
  const baseURL = baseOf(testInfo);
  await signInAs(page, uniqueDevName(testInfo));
  const authorization = await beginAuthorization(
    page.request,
    baseURL,
    options,
  );
  await page.goto(authorization.url);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Connect / }),
  ).toBeVisible();
  return authorization;
}

/** Presses Allow with the keyboard and waits for the browser to land on the client's address. */
export async function allowWithKeyboard(page: Page): Promise<URLSearchParams> {
  await tabTo(page, allow(page));
  await page.keyboard.press("Enter");
  await page.waitForURL(callbackAddress);
  return callbackQuery(page);
}

export async function untick(page: Page, label: string): Promise<void> {
  const box = page.getByRole("checkbox", { name: label });
  await tabTo(page, box);
  await page.keyboard.press("Space");
  await expect(box).not.toBeChecked();
}

export async function connected(
  page: Page,
  authorization: Authorization,
  query: URLSearchParams,
) {
  const code = query.get("code");
  expect(code).not.toBeNull();
  expect(query.get("state")).toBe(authorization.state);
  return await exchangeCode(page.request, authorization, code ?? "");
}
