import { exports } from "cloudflare:workers";
import { createSignedInPerson } from "./signed-in-person.ts";

// A synthetic OAuth client for the Worker tests: dynamic registration, authorization code with PKCE,
// and Streamable HTTP calls to `/mcp`, all against https://example.com (the configured test resource).
export const secureOrigin = "https://example.com";
export const resourceUrl = `${secureOrigin}/mcp`;
export const redirectUri = "http://127.0.0.1:8976/callback";

export async function createSecurePerson(displayName?: string) {
  return await createSignedInPerson({
    ...(displayName === undefined ? {} : { displayName }),
    origin: secureOrigin,
  });
}

export async function registerClient(name = "Claude Code"): Promise<string> {
  const response = await exports.default.fetch(
    `${secureOrigin}/oauth/register`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    },
  );
  if (response.status !== 201) {
    throw new Error(`Registration failed: ${String(response.status)}`);
  }
  const body = await response.json<{ client_id: string }>();
  return body.client_id;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function pkcePair() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function authorizeUrl(options: {
  clientId: string;
  challenge: string;
  scope?: string;
  state?: string;
}): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: options.clientId,
    redirect_uri: redirectUri,
    scope: options.scope ?? "mcp:read mcp:capture",
    state: options.state ?? "state-123",
    code_challenge: options.challenge,
    code_challenge_method: "S256",
    resource: resourceUrl,
  });
  return `${secureOrigin}/authorize?${query.toString()}`;
}

export type Consent = {
  response: Response;
  html: string;
  reference: string | null;
  /** The `Cookie` header value the consent form's POST needs: the session and the browser binding. */
  cookie: string;
};

/** Opens the consent screen as a signed-in browser would, keeping the binding cookie it sets. */
export async function openConsent(
  url: string,
  cookie: string,
): Promise<Consent> {
  const response = await exports.default.fetch(url, {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
  const html = await response.text();
  const binding = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .find((value) => value?.startsWith("__Host-mcp-consent="));
  const reference = /name="reference" value="([^"]+)"/.exec(html)?.[1] ?? null;
  return {
    response,
    html,
    reference,
    cookie: binding === undefined ? cookie : `${cookie}; ${binding}`,
  };
}

export function submitConsent(
  consent: { cookie: string; reference: string | null },
  fields: { decision: "allow" | "deny"; scopes: string[] },
  overrides: { origin?: string | null; reference?: string | null } = {},
): Promise<Response> {
  const body = new URLSearchParams();
  const reference = overrides.reference ?? consent.reference;
  if (reference !== null) body.set("reference", reference);
  body.set("decision", fields.decision);
  for (const scope of fields.scopes) body.append("scope", scope);
  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
    Cookie: consent.cookie,
  });
  const origin =
    overrides.origin === undefined ? secureOrigin : overrides.origin;
  if (origin !== null) headers.set("Origin", origin);
  return exports.default.fetch(`${secureOrigin}/authorize`, {
    method: "POST",
    redirect: "manual",
    headers,
    body,
  });
}

export type Tokens = { accessToken: string; refreshToken: string };

export async function exchange(
  clientId: string,
  body: Record<string, string>,
): Promise<Response> {
  return await exports.default.fetch(`${secureOrigin}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, ...body }),
  });
}

/** The authorization code from a consent redirect back to the client. */
export function codeFrom(response: Response): string {
  const location = new URL(response.headers.get("Location") ?? "");
  const code = location.searchParams.get("code");
  if (code === null) throw new Error(`No code in ${location.toString()}`);
  return code;
}

export async function tokensFor(
  clientId: string,
  code: string,
  verifier: string,
): Promise<Tokens> {
  const response = await exchange(clientId, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    resource: resourceUrl,
  });
  if (response.status !== 200) {
    throw new Error(
      `Exchange failed: ${String(response.status)} ${await response.text()}`,
    );
  }
  const body = await response.json<{
    access_token: string;
    refresh_token: string;
  }>();
  return { accessToken: body.access_token, refreshToken: body.refresh_token };
}

/** The whole flow for one signed-in person: register, consent to `scopes`, exchange the code. */
export async function connectClient(options: {
  cookie: string;
  scopes: string[];
  requested?: string;
  clientName?: string;
}) {
  const clientId = await registerClient(options.clientName);
  const { verifier, challenge } = await pkcePair();
  const consent = await openConsent(
    authorizeUrl({
      clientId,
      challenge,
      scope: options.requested ?? "mcp:read mcp:capture",
    }),
    options.cookie,
  );
  const approved = await submitConsent(consent, {
    decision: "allow",
    scopes: options.scopes,
  });
  const tokens = await tokensFor(clientId, codeFrom(approved), verifier);
  return { clientId, ...tokens };
}

type RpcResult = { status: number; body: unknown; headers: Headers };

async function readRpc(response: Response): Promise<unknown> {
  const text = await response.text();
  if (response.headers.get("Content-Type")?.includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line !== "");
    return data.length === 0
      ? null
      : JSON.parse(data[data.length - 1] ?? "null");
  }
  return text === "" ? null : (JSON.parse(text) as unknown);
}

/** One JSON-RPC request to `/mcp` with a bearer token. */
export async function callMcp(
  accessToken: string | null,
  method: string,
  parameters: Record<string, unknown> = {},
): Promise<RpcResult> {
  const headers = new Headers({
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18",
    // A real request always carries Host; the handler refuses one without it.
    Host: new URL(resourceUrl).host,
  });
  if (accessToken !== null)
    headers.set("Authorization", `Bearer ${accessToken}`);
  const response = await exports.default.fetch(resourceUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: parameters }),
  });
  const body = response.status === 401 ? null : await readRpc(response);
  return { status: response.status, body, headers: response.headers };
}

type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

export async function callTool(
  accessToken: string,
  name: string,
  argumentsObject: Record<string, unknown>,
): Promise<{ status: number; result: ToolResult | null }> {
  const { status, body } = await callMcp(accessToken, "tools/call", {
    name,
    arguments: argumentsObject,
  });
  const result =
    typeof body === "object" && body !== null && "result" in body
      ? (body.result as ToolResult)
      : null;
  return { status, result };
}
