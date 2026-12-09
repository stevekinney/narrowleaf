import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";

// A synthetic OAuth client for the end-to-end tests: dynamic registration, authorization code with
// PKCE, and Streamable HTTP calls to /mcp. Its redirect address is a real listener on a free
// loopback port. A route in the browser can't catch the redirect that follows a form submitted
// before the page has hydrated, and a listener catches both.
export const callbackAddress = /127\.0\.0\.1:\d+\/callback/;
const listeners: Server[] = [];

async function listenForCallback(): Promise<string> {
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(
      "<!doctype html><title>Callback</title><p>Back in the client.</p>",
    );
  });
  listeners.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${String(port)}/callback`;
}

/** Stops every callback listener the test started. */
export async function closeCallbackListeners(): Promise<void> {
  const open = listeners.splice(0);
  await Promise.all(
    open.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
}

export type Authorization = {
  redirectUri: string;
  clientId: string;
  verifier: string;
  state: string;
  url: string;
  resource: string;
};

type Tokens = { accessToken: string; refreshToken: string };

function base64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

/** Registers a client, as an MCP client does, and returns the request the browser will open. */
export async function beginAuthorization(
  request: APIRequestContext,
  baseURL: string,
  options: { clientName?: string; scope?: string } = {},
): Promise<Authorization> {
  const redirectUri = await listenForCallback();
  const registered = await request.post(`${baseURL}/oauth/register`, {
    data: {
      client_name: options.clientName ?? "Claude Code",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
  });
  const { client_id: clientId } = (await registered.json()) as {
    client_id: string;
  };
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  const state = randomUUID();
  const resource = `${baseURL}/mcp`;
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: options.scope ?? "mcp:read mcp:capture",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource,
  });
  return {
    redirectUri,
    clientId,
    verifier,
    state,
    resource,
    url: `${baseURL}/authorize?${query.toString()}`,
  };
}

/** The query of the address the browser was sent back to. */
export function callbackQuery(page: Page): URLSearchParams {
  return new URL(page.url()).searchParams;
}

export async function exchangeCode(
  request: APIRequestContext,
  authorization: Authorization,
  code: string,
): Promise<Tokens> {
  const response = await request.post("/oauth/token", {
    form: {
      grant_type: "authorization_code",
      client_id: authorization.clientId,
      code,
      redirect_uri: authorization.redirectUri,
      code_verifier: authorization.verifier,
      resource: authorization.resource,
    },
  });
  const body = (await response.json()) as {
    access_token: string;
    refresh_token: string;
  };
  return { accessToken: body.access_token, refreshToken: body.refresh_token };
}

export function refresh(
  request: APIRequestContext,
  clientId: string,
  refreshToken: string,
): Promise<APIResponse> {
  return request.post("/oauth/token", {
    form: {
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: refreshToken,
    },
  });
}

async function rpcBody(response: APIResponse): Promise<unknown> {
  const text = await response.text();
  if (text === "") return null;
  if (response.headers()["content-type"]?.includes("text/event-stream")) {
    const line = text
      .split("\n")
      .filter((candidate) => candidate.startsWith("data:"))
      .at(-1);
    return line === undefined ? null : JSON.parse(line.slice(5).trim());
  }
  return JSON.parse(text);
}

export type ToolResult = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

/** One tool call. A 401 has no JSON-RPC body, so `result` is `null` and `status` says why. */
export async function callTool(
  request: APIRequestContext,
  accessToken: string,
  call: { name: string; arguments: Record<string, unknown> },
): Promise<{ status: number; result: ToolResult | null; challenge: string }> {
  const response = await request.post("/mcp", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: call,
    },
  });
  const challenge = response.headers()["www-authenticate"] ?? "";
  if (response.status() === 401)
    return { status: 401, result: null, challenge };
  const body = (await rpcBody(response)) as { result?: ToolResult } | null;
  return {
    status: response.status(),
    result: body?.result ?? null,
    challenge,
  };
}
