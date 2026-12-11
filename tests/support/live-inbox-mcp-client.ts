import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { tabTo } from "./keyboard.ts";
import {
  beginAuthorization,
  callbackAddress,
  callbackQuery,
  callTool,
  exchangeCode,
} from "./oauth-client.ts";
import { openProfile } from "./profile.ts";
import type { Person } from "./two-people.ts";

/** A synthetic MCP client that holds a bearer token and nothing else: no cookies, no session. */
export type ConnectedClient = {
  accessToken: string;
  clientId: string;
  request: APIRequestContext;
  dispose: () => Promise<void>;
};

export type ConnectionOptions = {
  baseURL: string;
  /** The scope the client asks for. Defaults to both. */
  scope?: string;
};

/**
 * Registers a client, sends the person's own browser (a second tab in their context, so the open
 * Inbox stays put) through the consent screen, presses Allow with the keyboard, and exchanges the
 * code for a token.
 */
export async function connectClient(
  person: Person,
  options: ConnectionOptions,
): Promise<ConnectedClient> {
  const { baseURL } = options;
  const client = await playwrightRequest.newContext({ baseURL });
  const authorization = await beginAuthorization(client, baseURL, {
    ...(options.scope === undefined ? {} : { scope: options.scope }),
  });
  const consent = await person.context.newPage();
  await consent.goto(authorization.url);
  await expect(
    consent.getByRole("heading", { level: 1, name: /^Connect / }),
  ).toBeVisible();
  await tabTo(consent, consent.getByRole("button", { name: "Allow" }));
  await consent.keyboard.press("Enter");
  await consent.waitForURL(callbackAddress);
  const query = callbackQuery(consent);
  expect(query.get("state")).toBe(authorization.state);
  const code = query.get("code");
  expect(code).not.toBeNull();
  await consent.close();
  const tokens = await exchangeCode(client, authorization, code ?? "");
  return {
    accessToken: tokens.accessToken,
    clientId: authorization.clientId,
    request: client,
    dispose: () => client.dispose(),
  };
}

/** One `capture_to_inbox` call over Streamable HTTP, made as the client and nobody else. */
export function captureOverMcp(
  client: ConnectedClient,
  capture: { id: string; title: string },
) {
  return callTool(client.request, client.accessToken, {
    name: "capture_to_inbox",
    arguments: capture,
  });
}

/** Disconnects the person's only connected app from Profile, in a tab of its own. */
export async function disconnectFromProfile(person: Person): Promise<void> {
  const profile = await person.context.newPage();
  await openProfile(profile);
  await profile
    .getByRole("button", { name: /^Disconnect Claude Code/ })
    .click();
  const dialog = profile.getByRole("alertdialog", {
    name: "Disconnect Claude Code?",
  });
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await expect(profile.getByText("No connected apps")).toBeVisible();
  await profile.close();
}

async function firstFrameOf(page: Page): Promise<unknown> {
  return await page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const url = new URL("/inbox/updates", window.location.href);
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        const socket = new WebSocket(url);
        socket.addEventListener("message", (event: MessageEvent<string>) => {
          resolve(JSON.parse(event.data));
          socket.close();
        });
        socket.addEventListener("error", () => {
          reject(new Error("The update socket failed."));
        });
      }),
  );
}

/**
 * The person's current change version, from the first frame of a socket opened in a throwaway tab
 * that no spy is attached to, so reading it never shows up in an Inbox's own frame count.
 */
export async function currentVersion(person: Person): Promise<number> {
  const probe = await person.context.newPage();
  await probe.goto("/profile");
  const frame = await firstFrameOf(probe);
  await probe.close();
  const version: unknown =
    typeof frame === "object" && frame !== null
      ? Reflect.get(frame, "version")
      : undefined;
  if (typeof version !== "number") throw new Error("There was no version.");
  return version;
}
