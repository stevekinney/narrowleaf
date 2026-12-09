import { randomUUID } from "node:crypto";
import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

/** A client that isn't the person's open page: its own cookies, its own session. */
export type RemoteClient = { request: APIRequestContext; origin: string };

/**
 * THE SEAM. A capture that arrives from another client, made as the person who owns `from`.
 *
 * Today it posts to the development-only `/development/remote-capture`, which calls the same
 * `captureAndPublish` on the person's own object that the MCP `capture_to_inbox` tool calls after it
 * has checked the grant. When that tool exists, make this function call it instead (an MCP client
 * authorized as this person, with `id` and `title`); the specs in `live-inbox.spec.ts` don't change.
 * `from` is either the person's open page, whose cookies it borrows, or a `RemoteClient`.
 */
export async function captureRemotely(
  from: Page | RemoteClient,
  capture: { title: string; id?: string },
): Promise<{ id: string }> {
  const client: RemoteClient =
    "goto" in from
      ? { request: from.request, origin: new URL(from.url()).origin }
      : from;
  const id = capture.id ?? randomUUID();
  const response = await client.request.post("/development/remote-capture", {
    headers: { Origin: client.origin },
    form: { id, title: capture.title },
  });
  expect(response.ok()).toBe(true);
  return { id };
}

/**
 * A second, separately signed-in session for the same person (the development sign-in finds the
 * person by name). Close it with `dispose()` when the test is over.
 */
export async function signInSecondSession(
  origin: string,
  name: string,
): Promise<RemoteClient & { dispose: () => Promise<void> }> {
  const context = await playwrightRequest.newContext({ baseURL: origin });
  const response = await context.post("/auth/development/finish", {
    headers: { Origin: origin },
    form: { name },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  return {
    request: context,
    origin,
    dispose: () => context.dispose(),
  };
}
