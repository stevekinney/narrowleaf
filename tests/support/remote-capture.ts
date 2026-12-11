import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import {
  captureOverMcp,
  connectClient,
  type ConnectedClient,
} from "./live-inbox-mcp-client.ts";
import type { Person } from "./two-people.ts";

/** An MCP client authorized as `person`, holding a bearer token and no browser session. */
export async function connectRemoteClient(
  person: Person,
): Promise<ConnectedClient> {
  return connectClient(person, {
    baseURL: new URL(person.page.url()).origin,
  });
}

/**
 * A capture that arrives from another client: the MCP `capture_to_inbox` tool, called over
 * Streamable HTTP with a bearer token for `from`. Pass a person to connect a client for the one
 * call, or a client the test connected earlier (for example before the page's session ends).
 */
export async function captureRemotely(
  from: Person | ConnectedClient,
  capture: { title: string; id?: string },
): Promise<{ id: string }> {
  const id = capture.id ?? randomUUID();
  const client = "accessToken" in from ? from : await connectRemoteClient(from);
  try {
    const response = await captureOverMcp(client, { id, title: capture.title });
    expect(response.status).toBe(200);
    expect(response.result?.isError).toBeUndefined();
  } finally {
    if (client !== from) await client.dispose();
  }
  return { id };
}
