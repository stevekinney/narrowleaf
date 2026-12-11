import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import {
  callMcp,
  callTool,
  connectClient,
  createSecurePerson,
  exchange,
  resourceUrl,
  secureOrigin,
} from "../test-support/oauth-client.ts";

const fullAccess = ["mcp:read", "mcp:capture"];

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

/** Connects one new person and returns what a test needs to act as them and as their client. */
async function connect(scopes = fullAccess, clientName = "Claude Code") {
  const person = await createSecurePerson();
  const client = await connectClient({
    cookie: person.cookie,
    scopes,
    clientName,
  });
  const [grant] = await storeFor(person.ownerId).listMcpGrants();
  if (grant === undefined) throw new Error("No grant was stored.");
  return { person, client, grant };
}

function titlesOf(result: { structuredContent?: Record<string, unknown> }) {
  const items = result.structuredContent?.items as { title: string }[];
  return items.map((item) => item.title);
}

test("without a token, /mcp answers 401 with the resource challenge", async () => {
  const { status, headers } = await callMcp(null, "tools/list");
  expect(status).toBe(401);
  const challenge = headers.get("WWW-Authenticate") ?? "";
  expect(challenge).toContain("Bearer");
  expect(challenge).toContain(
    `resource_metadata="${secureOrigin}/.well-known/oauth-protected-resource/mcp"`,
  );
});

test("publishes the protected resource and the authorization server", async () => {
  const resource = await exports.default.fetch(
    `${secureOrigin}/.well-known/oauth-protected-resource/mcp`,
  );
  expect(resource.status).toBe(200);
  const metadata = await resource.json<{
    resource: string;
    scopes_supported: string[];
    authorization_servers: string[];
  }>();
  expect(metadata.resource).toBe(resourceUrl);
  expect(metadata.scopes_supported).toEqual(fullAccess);
  expect(metadata.authorization_servers).toEqual([secureOrigin]);

  const server = await exports.default.fetch(
    `${secureOrigin}/.well-known/oauth-authorization-server`,
  );
  const authorization = await server.json<{
    authorization_endpoint: string;
    token_endpoint: string;
    registration_endpoint: string;
    code_challenge_methods_supported: string[];
  }>();
  expect(authorization.authorization_endpoint).toBe(
    `${secureOrigin}/authorize`,
  );
  expect(authorization.token_endpoint).toBe(`${secureOrigin}/oauth/token`);
  expect(authorization.registration_endpoint).toBe(
    `${secureOrigin}/oauth/register`,
  );
  expect(authorization.code_challenge_methods_supported).toContain("S256");
});

test("offers exactly two tools", async () => {
  const { client } = await connect();
  const { body } = await callMcp(client.accessToken, "tools/list");
  const tools = (body as { result: { tools: { name: string }[] } }).result
    .tools;
  expect(tools.map((tool) => tool.name).toSorted()).toEqual([
    "capture_to_inbox",
    "list_inbox",
  ]);
});

test("captures, repeats without duplicating, and lists newest first", async () => {
  const { client } = await connect();
  const id = crypto.randomUUID();
  const first = await callTool(client.accessToken, "capture_to_inbox", {
    id,
    title: "  Call the plumber ",
  });
  expect(first.status).toBe(200);
  expect(first.result?.isError).toBeUndefined();
  const again = await callTool(client.accessToken, "capture_to_inbox", {
    id,
    title: "Something else",
  });
  expect(again.result?.structuredContent).toEqual(
    first.result?.structuredContent,
  );
  await callTool(client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Water the plants",
  });
  const listed = await callTool(client.accessToken, "list_inbox", {});
  expect(listed.result?.structuredContent?.total).toBe(2);
  expect(titlesOf(listed.result ?? { content: [] })).toEqual([
    "Water the plants",
    "Call the plumber",
  ]);
});

test("pages with an opaque cursor", async () => {
  const { client } = await connect();
  for (const title of ["One", "Two", "Three"]) {
    await callTool(client.accessToken, "capture_to_inbox", {
      id: crypto.randomUUID(),
      title,
    });
  }
  const first = await callTool(client.accessToken, "list_inbox", { limit: 2 });
  const cursor = first.result?.structuredContent?.nextCursor;
  expect(typeof cursor).toBe("string");
  const second = await callTool(client.accessToken, "list_inbox", {
    limit: 2,
    cursor,
  });
  expect(titlesOf(first.result ?? { content: [] })).toEqual(["Three", "Two"]);
  expect(titlesOf(second.result ?? { content: [] })).toEqual(["One"]);
  expect(second.result?.structuredContent?.nextCursor).toBeNull();
});

test("a read-only grant lists and is refused a capture, writing nothing", async () => {
  const { person, client } = await connect(["mcp:read"]);
  const refused = await callTool(client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Nope",
  });
  expect(refused.result?.isError).toBe(true);
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
    status: 403,
  });
  expect(refused.result?.structuredContent?.requestId).toEqual(
    expect.any(String),
  );
  const listed = await callTool(client.accessToken, "list_inbox", {});
  expect(listed.result?.isError).toBeUndefined();
  expect(listed.result?.structuredContent?.total).toBe(0);
  expect(
    (await storeFor(person.ownerId).listInbox({ cursor: null, limit: 5 }))
      .total,
  ).toBe(0);
});

test("a capture-only grant adds and is refused a read", async () => {
  const { client } = await connect(["mcp:capture"]);
  const added = await callTool(client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Kept",
  });
  expect(added.result?.isError).toBeUndefined();
  const refused = await callTool(client.accessToken, "list_inbox", {});
  expect(refused.result?.structuredContent).toMatchObject({
    error: "insufficient_scope",
    status: 403,
  });
});

test("a title over the limit is a structured validation failure", async () => {
  const { client } = await connect();
  const { result } = await callTool(client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "x".repeat(501),
  });
  expect(result?.isError).toBe(true);
  expect(result?.structuredContent).toMatchObject({
    error: "validation_failed",
    status: 422,
  });
});

test("an empty title is a structured validation failure", async () => {
  const { client } = await connect();
  const { result } = await callTool(client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "   ",
  });
  expect(result?.structuredContent).toMatchObject({
    error: "validation_failed",
    status: 422,
  });
});

test("disconnecting refuses the same token on the next call, though the provider still accepts it", async () => {
  const { person, client, grant } = await connect();
  const before = await callTool(client.accessToken, "list_inbox", {});
  expect(before.status).toBe(200);

  const revoked = await storeFor(person.ownerId).revokeMcpGrant(grant.id);
  expect(revoked?.revoked).toBe(true);

  // The provider's own record was not touched, so its token still verifies; the app grant decides.
  const after = await callMcp(client.accessToken, "tools/list");
  expect(after.status).toBe(401);
  expect(after.headers.get("WWW-Authenticate")).toContain(
    'error="invalid_token"',
  );
});

test("a refresh after disconnecting is refused and issues no token", async () => {
  const { person, client, grant } = await connect();
  await storeFor(person.ownerId).revokeMcpGrant(grant.id);
  const response = await exchange(client.clientId, {
    grant_type: "refresh_token",
    refresh_token: client.refreshToken,
  });
  expect(response.status).toBe(400);
  const body = await response.json<{ error: string; access_token?: string }>();
  expect(body.error).toBe("invalid_grant");
  expect(body.access_token).toBeUndefined();
});

test("a repeated disconnect is stable and writes nothing the second time", async () => {
  const { person, grant } = await connect();
  const store = storeFor(person.ownerId);
  const first = await store.revokeMcpGrant(grant.id);
  const versionAfterFirst = await store.getVersion();
  const second = await store.revokeMcpGrant(grant.id);
  expect(first?.revoked).toBe(true);
  expect(second?.revoked).toBe(false);
  expect(second?.providerGrantId).toBe(first?.providerGrantId);
  expect(await store.getVersion()).toBe(versionAfterFirst);
  expect(await store.listMcpGrants()).toEqual([]);
});

test("a different person cannot disconnect someone else's grant", async () => {
  const owner = await connect();
  const stranger = await createSecurePerson();
  const attempt = await storeFor(stranger.ownerId).revokeMcpGrant(
    owner.grant.id,
  );
  expect(attempt).toBeNull();
  const still = await callTool(owner.client.accessToken, "list_inbox", {});
  expect(still.status).toBe(200);
  expect(still.result?.isError).toBeUndefined();
});

test("two people's tokens reach only their own Inbox", async () => {
  const first = await connect();
  const second = await connect();
  await callTool(first.client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Only for the first person",
  });
  await callTool(second.client.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Only for the second person",
  });
  const firstList = await callTool(first.client.accessToken, "list_inbox", {});
  const secondList = await callTool(
    second.client.accessToken,
    "list_inbox",
    {},
  );
  expect(titlesOf(firstList.result ?? { content: [] })).toEqual([
    "Only for the first person",
  ]);
  expect(titlesOf(secondList.result ?? { content: [] })).toEqual([
    "Only for the second person",
  ]);
  expect(
    (
      await storeFor(first.person.ownerId).listInbox({
        cursor: null,
        limit: 10,
      })
    ).total,
  ).toBe(1);
});

test("a tool call that loses the race with a disconnect gets invalid_token and writes nothing", async () => {
  const { person, grant } = await connect();
  const store = storeFor(person.ownerId);
  await store.revokeMcpGrant(grant.id);
  const { captureToInbox, listInbox } =
    await import("../application/library/mcp/mcp-tools.ts");
  const access = {
    user: store,
    applicationGrantId: grant.id,
    requestId: "request-1",
  };
  const written = await captureToInbox(access, {
    id: crypto.randomUUID(),
    title: "Too late",
  });
  expect(written.structuredContent).toMatchObject({
    error: "invalid_token",
    status: 401,
  });
  const read = await listInbox(access, {});
  expect(read.structuredContent).toMatchObject({ error: "invalid_token" });
  expect((await store.listInbox({ cursor: null, limit: 5 })).total).toBe(0);
});

test("initializes over Streamable HTTP and lists exactly the workshop tools", async () => {
  const { client } = await connect();
  const initialized = await callMcp(client.accessToken, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "workerd-test", version: "1.0.0" },
  });
  expect(initialized.status).toBe(200);
  const result = (
    initialized.body as {
      result: {
        serverInfo: { name: string };
        capabilities: { tools?: unknown };
      };
    }
  ).result;
  expect(result.serverInfo.name).toBe("narrowleaf");
  expect(result.capabilities.tools).toBeDefined();
  const { body } = await callMcp(client.accessToken, "tools/list");
  const tools = (body as { result: { tools: { name: string }[] } }).result
    .tools;
  expect(tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(["list_inbox", "capture_to_inbox"]),
  );
  expect(tools).toHaveLength(2);
});
