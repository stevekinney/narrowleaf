import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import {
  createSecurePerson,
  openConsent,
  redirectUri,
  resourceUrl,
  submitConsent,
} from "../test-support/oauth-client.ts";

// One connection made by the MCP SDK's own client, the way Claude Code or Codex make it: the
// transport finds the authorization server from the 401 challenge, registers, and builds the
// authorize URL with PKCE and the resource. The test is the person's browser, which answers consent
// and hands the authorization code back to the transport. Every request runs against the Worker.

/** The client side of OAuth: keeps what the SDK saves and hands the authorize URL to the test. */
class TestOAuthProvider implements OAuthClientProvider {
  authorizationUrl: URL | null = null;
  private information: StoredOAuthClientInformation | undefined;
  private saved: StoredOAuthTokens | undefined;
  private verifier = "";
  private discovery: OAuthDiscoveryState | undefined;

  get redirectUrl() {
    return redirectUri;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Official SDK Client",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  clientInformation() {
    return this.information;
  }

  saveClientInformation(information: StoredOAuthClientInformation) {
    this.information = information;
  }

  tokens() {
    return this.saved;
  }

  saveTokens(tokens: StoredOAuthTokens) {
    this.saved = tokens;
  }

  redirectToAuthorization(authorizationUrl: URL) {
    this.authorizationUrl = authorizationUrl;
  }

  saveCodeVerifier(codeVerifier: string) {
    this.verifier = codeVerifier;
  }

  codeVerifier() {
    return this.verifier;
  }

  saveDiscoveryState(state: OAuthDiscoveryState) {
    this.discovery = state;
  }

  discoveryState() {
    return this.discovery;
  }
}

function transportFor(provider: TestOAuthProvider) {
  return new StreamableHTTPClientTransport(new URL(resourceUrl), {
    authProvider: provider,
    // The Worker is the server, so requests go to it directly rather than over a network. A real
    // request carries Host, which the MCP handler requires, so this adds it as the network would.
    fetch: (input, init) => {
      const request = new Request(input, init);
      request.headers.set("Host", new URL(request.url).host);
      return exports.default.fetch(request);
    },
  });
}

function newClient() {
  return new Client({ name: "official-sdk-test", version: "1.0.0" });
}

/** The SDK's first connection: a 401 with the resource challenge, after which it hands over the authorize URL. */
async function startAuthorization(provider: TestOAuthProvider) {
  const transport = transportFor(provider);
  await expect(newClient().connect(transport)).rejects.toBeInstanceOf(
    UnauthorizedError,
  );
  const url = provider.authorizationUrl;
  if (url === null) throw new Error("The client never asked to authorize.");
  expect(url.pathname).toBe("/authorize");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("resource")).toBe(resourceUrl);
  expect(url.searchParams.get("scope")?.split(" ").toSorted()).toEqual([
    "mcp:capture",
    "mcp:read",
  ]);
  return { transport, url };
}

/** The person approves in their browser; the client's redirect carries the code and the state back. */
async function approveInBrowser(cookie: string, url: URL) {
  const consent = await openConsent(url.toString(), cookie);
  expect(consent.html).toContain("Official SDK Client");
  const approved = await submitConsent(consent, {
    decision: "allow",
    scopes: ["mcp:read", "mcp:capture"],
  });
  expect(approved.status).toBe(302);
  const callback = new URL(approved.headers.get("Location") ?? "");
  expect(callback.searchParams.get("state")).toBe(
    url.searchParams.get("state"),
  );
  return callback.searchParams;
}

test("the MCP SDK's own client connects through OAuth, initializes over Streamable HTTP and lists the two tools", async () => {
  const person = await createSecurePerson();
  const provider = new TestOAuthProvider();
  const { transport, url } = await startAuthorization(provider);
  await transport.finishAuth(await approveInBrowser(person.cookie, url));

  // A new connection now carries the token: initialize succeeds and the catalog is the two tools.
  const client = newClient();
  await client.connect(transportFor(provider));
  try {
    expect(client.getServerVersion()?.name).toBe("narrowleaf");
    expect(client.getServerCapabilities()?.tools).toBeDefined();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).toSorted()).toEqual([
      "capture_to_inbox",
      "list_inbox",
    ]);
    const captured = await client.callTool({
      name: "capture_to_inbox",
      arguments: { id: crypto.randomUUID(), title: "From the official client" },
    });
    expect(captured.isError).toBeFalsy();
  } finally {
    await client.close();
  }
  const store = environment.OWNER_STORE.getByName(person.ownerId);
  const [grant] = await store.listMcpGrants();
  expect(grant?.clientName).toBe("Official SDK Client");
  expect((await store.listInbox({ cursor: null, limit: 5 })).total).toBe(1);
});
