import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createMcpApiHandler } from "../application/library/mcp/mcp-handler.ts";
import {
  callTool,
  connectClient,
  createSecurePerson,
  resourceUrl,
} from "../test-support/oauth-client.ts";

// The structured tool errors of documentation/decisions/0035-preserve-clarify-drafts-and-structure-mcp-errors.md
// that a client can't cause with its own input: the write limit and a failing store.

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

async function connect() {
  const person = await createSecurePerson();
  const client = await connectClient({
    cookie: person.cookie,
    scopes: ["mcp:read", "mcp:capture"],
  });
  const [grant] = await storeFor(person.ownerId).listMcpGrants();
  if (grant === undefined) throw new Error("No grant was stored.");
  return { person, client, grant };
}

/** The fields every tool error carries, without a matcher that types as `any`. */
function expectToolError(
  structured: Record<string, unknown> | undefined,
  expected: Record<string, unknown>,
) {
  expect(structured).toMatchObject(expected);
  expect(typeof structured?.requestId).toBe("string");
  expect(Object.keys(structured ?? {}).toSorted()).toEqual(
    [...Object.keys(expected), "requestId"].toSorted(),
  );
}

function fillWriteLimit(ownerId: string): Promise<void> {
  return runInDurableObject(storeFor(ownerId), (_instance, state) => {
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, 120)",
      Date.now(),
    );
  });
}

test("a capture past the write limit is a structured rate_limited error with retryAfterSeconds, and writes nothing", async () => {
  const { person, client } = await connect();
  await fillWriteLimit(person.ownerId);
  const store = storeFor(person.ownerId);
  const versionBefore = await store.getVersion();
  const { status, result } = await callTool(
    client.accessToken,
    "capture_to_inbox",
    { id: crypto.randomUUID(), title: "One too many" },
  );
  expect(status).toBe(200);
  expect(result?.isError).toBe(true);
  expect(result?.content).toHaveLength(1);
  expect(result?.content[0]?.type).toBe("text");
  const structured = result?.structuredContent;
  expect(structured).toMatchObject({ error: "rate_limited", status: 429 });
  expect(typeof structured?.requestId).toBe("string");
  expect(Object.keys(structured ?? {}).toSorted()).toEqual([
    "error",
    "requestId",
    "retryAfterSeconds",
    "status",
  ]);
  expect(structured?.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  expect((await store.listInbox({ cursor: null, limit: 5 })).total).toBe(0);
  expect(await store.getVersion()).toBe(versionBefore);
});

type FailingCall = {
  ownerId: string;
  grantId: string;
  /** The store method the tool reaches, which fails. */
  method: "captureForGrant" | "listInboxForGrant";
  failure: () => Promise<never>;
  tool: { name: string; arguments: Record<string, unknown> };
};

/**
 * One tool call through the real handler and tools, with the person's store failing at the call
 * the tool makes. The grant check before dispatch uses the real store, so only the tool is hit.
 */
async function callWithFailingStore(call: FailingCall) {
  const failing = new Proxy(storeFor(call.ownerId), {
    get(target, property) {
      if (property === call.method) return call.failure;
      return Reflect.get(target, property) as unknown;
    },
  });
  const handler = createMcpApiHandler({
    resource: resourceUrl,
    resolveOwner: () => failing,
  });
  const headers = new Headers({
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18",
    Host: new URL(resourceUrl).host,
  });
  const response = await handler.fetch(
    new Request(resourceUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: call.tool,
      }),
    }),
    environment,
    {
      props: { ownerId: call.ownerId, applicationGrantId: call.grantId },
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext,
  );
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data:"));
  const body = JSON.parse(line === undefined ? text : line.slice(5)) as {
    result: {
      isError?: boolean;
      content: { type: string; text: string }[];
      structuredContent?: Record<string, unknown>;
    };
  };
  return { status: response.status, result: body.result };
}

const overloaded = () =>
  Promise.reject(
    Object.assign(new Error("busy"), { retryable: true, overloaded: true }),
  );

test("a store that is temporarily unavailable is a structured unavailable error, on a capture and on a read", async () => {
  const { person, grant } = await connect();
  const access = { ownerId: person.ownerId, grantId: grant.id };
  const captured = await callWithFailingStore({
    ...access,
    method: "captureForGrant",
    failure: overloaded,
    tool: {
      name: "capture_to_inbox",
      arguments: { id: crypto.randomUUID(), title: "Try later" },
    },
  });
  expect(captured.status).toBe(200);
  expect(captured.result.isError).toBe(true);
  expect(captured.result.content).toHaveLength(1);
  expectToolError(captured.result.structuredContent, {
    error: "unavailable",
    status: 503,
  });
  const read = await callWithFailingStore({
    ...access,
    method: "listInboxForGrant",
    failure: overloaded,
    tool: { name: "list_inbox", arguments: {} },
  });
  expectToolError(read.result.structuredContent, {
    error: "unavailable",
    status: 503,
  });
  expect(
    (await storeFor(person.ownerId).listInbox({ cursor: null, limit: 5 }))
      .total,
  ).toBe(0);
});

test("a store failure that isn't temporary is a structured unexpected error that tells the client nothing more", async () => {
  const { person, grant } = await connect();
  const secret = "internal detail that must not reach the client";
  const { result } = await callWithFailingStore({
    ownerId: person.ownerId,
    grantId: grant.id,
    method: "captureForGrant",
    failure: () => Promise.reject(new Error(secret)),
    tool: {
      name: "capture_to_inbox",
      arguments: { id: crypto.randomUUID(), title: "Break" },
    },
  });
  expect(result.isError).toBe(true);
  expectToolError(result.structuredContent, {
    error: "unexpected",
    status: 500,
  });
  expect(JSON.stringify(result)).not.toContain(secret);
});
