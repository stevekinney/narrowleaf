import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import {
  callMcp,
  callTool,
  connectClient,
  createSecurePerson,
  exchange,
  secureOrigin,
} from "../../test-support/oauth-client.ts";
import { disconnectGrant } from "../library/mcp/disconnect.ts";

type Options = { cookie?: string; origin?: string | null };

function post(path: string, fields: Record<string, string>, options: Options) {
  const headers = new Headers({
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (options.cookie !== undefined) headers.set("Cookie", options.cookie);
  const sentOrigin =
    options.origin === undefined ? secureOrigin : options.origin;
  if (sentOrigin !== null) headers.set("Origin", sentOrigin);
  return exports.default.fetch(`${secureOrigin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams(fields),
  });
}

function get(path: string, cookie: string) {
  return exports.default.fetch(`${secureOrigin}${path}`, {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
}

function disconnect(grantId: string, options: Options) {
  return post(
    "/profile",
    { intent: "disconnect-application", grantId },
    options,
  );
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

async function connect(
  clientName = "Claude Code",
  scopes = ["mcp:read", "mcp:capture"],
) {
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

test("with nothing connected, Profile says so under its own heading", async () => {
  const person = await createSecurePerson();
  const html = await (await get("/profile", person.cookie)).text();
  expect(html).toContain('id="connected-applications-heading"');
  expect(html).toContain("Connected apps");
  expect(html).toContain("No connected apps");
  expect(html).not.toContain("Disconnect");
});

test("lists each approval with its name, permissions and time, and a Disconnect for each", async () => {
  const { person } = await connect("Claude Code", ["mcp:read"]);
  await connectClient({
    cookie: person.cookie,
    scopes: ["mcp:read", "mcp:capture"],
    clientName: "Codex",
  });
  const html = await (await get("/profile", person.cookie)).text();
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html).toContain("Claude Code");
  expect(html).toContain("Codex");
  expect(html).toContain("Read your Inbox");
  expect(html).toContain("Read your Inbox · Add items to your Inbox");
  expect(html).toMatch(/Approved [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}/);
  expect(html.match(/data-slot="disconnect"/g)).toHaveLength(2);
  expect(html).toMatch(/aria-label="Disconnect Claude Code, approved /);
});

test("another person's approvals never appear", async () => {
  await connect("Someone Else's Client");
  const person = await createSecurePerson();
  const html = await (await get("/profile", person.cookie)).text();
  expect(html).not.toContain("Someone Else");
  expect(html).toContain("No connected apps");
});

test("Disconnect revokes the grant, the next call and the refresh, and says so", async () => {
  const { person, client, grant } = await connect();
  const response = await disconnect(grant.id, { cookie: person.cookie });
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(
    "/profile?status=application-disconnected",
  );
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);

  const call = await callMcp(client.accessToken, "tools/list");
  expect(call.status).toBe(401);
  const refreshed = await exchange(client.clientId, {
    grant_type: "refresh_token",
    refresh_token: client.refreshToken,
  });
  expect(refreshed.status).toBe(400);

  const page = await get(
    "/profile?status=application-disconnected",
    person.cookie,
  );
  const html = await page.text();
  expect(html).toMatch(/<p role="status"[^>]*>.*Disconnected<\/p>/s);
  expect(html).toContain("No connected apps");
});

test("disconnecting one approval leaves the other working", async () => {
  const { person, client, grant } = await connect("Claude Code");
  const other = await connectClient({
    cookie: person.cookie,
    scopes: ["mcp:read"],
    clientName: "Codex",
  });
  await disconnect(grant.id, { cookie: person.cookie });
  expect((await callMcp(client.accessToken, "tools/list")).status).toBe(401);
  expect((await callMcp(other.accessToken, "tools/list")).status).toBe(200);
  const grants = await storeFor(person.ownerId).listMcpGrants();
  expect(grants.map((remaining) => remaining.clientName)).toEqual(["Codex"]);
});

test("with two grants of the same name, disconnecting one refuses its issued token's next capture and leaves the other working", async () => {
  const person = await createSecurePerson();
  const store = storeFor(person.ownerId);
  const first = await connectClient({
    cookie: person.cookie,
    scopes: ["mcp:read", "mcp:capture"],
    clientName: "Claude Code",
  });
  const [firstGrant] = await store.listMcpGrants();
  const second = await connectClient({
    cookie: person.cookie,
    scopes: ["mcp:read", "mcp:capture"],
    clientName: "Claude Code",
  });
  const grants = await store.listMcpGrants();
  expect(grants.map((grant) => grant.clientName)).toEqual([
    "Claude Code",
    "Claude Code",
  ]);
  expect(firstGrant).toBeDefined();
  expect(
    (
      await callTool(first.accessToken, "capture_to_inbox", {
        id: crypto.randomUUID(),
        title: "Before",
      })
    ).result?.isError,
  ).toBeUndefined();

  const disconnected = await disconnect(firstGrant?.id ?? "", {
    cookie: person.cookie,
  });
  expect(disconnected.status).toBe(303);

  // No waiting: the very next call with the token that was already issued is refused.
  const versionBefore = await store.getVersion();
  const totalBefore = (await store.listInbox({ cursor: null, limit: 5 })).total;
  const refused = await callTool(first.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "After disconnect",
  });
  expect(refused.status).toBe(401);
  expect(refused.result).toBeNull();
  expect(await store.getVersion()).toBe(versionBefore);
  expect((await store.listInbox({ cursor: null, limit: 5 })).total).toBe(
    totalBefore,
  );

  const other = await callTool(second.accessToken, "capture_to_inbox", {
    id: crypto.randomUUID(),
    title: "Still allowed",
  });
  expect(other.status).toBe(200);
  expect(other.result?.isError).toBeUndefined();
  expect((await store.listInbox({ cursor: null, limit: 5 })).total).toBe(
    totalBefore + 1,
  );
  const remaining = await store.listMcpGrants();
  expect(remaining).toHaveLength(1);
  expect(remaining[0]?.id).not.toBe(firstGrant?.id);
});

test("a repeated Disconnect gives the same answer and writes nothing", async () => {
  const { person, grant } = await connect();
  const store = storeFor(person.ownerId);
  const first = await disconnect(grant.id, { cookie: person.cookie });
  const version = await store.getVersion();
  const second = await disconnect(grant.id, { cookie: person.cookie });
  expect(first.status).toBe(303);
  expect(second.status).toBe(303);
  expect(second.headers.get("Location")).toBe(first.headers.get("Location"));
  expect(await store.getVersion()).toBe(version);
});

test("another person's Disconnect for this grant is a 404 and changes nothing", async () => {
  const { person, client, grant } = await connect();
  const stranger = await createSecurePerson();
  const response = await disconnect(grant.id, { cookie: stranger.cookie });
  expect(response.status).toBe(404);
  expect(await storeFor(person.ownerId).listMcpGrants()).toHaveLength(1);
  expect((await callMcp(client.accessToken, "tools/list")).status).toBe(200);
});

test("an id that was never issued is a 404 too, the same as someone else's", async () => {
  const person = await createSecurePerson();
  const response = await disconnect(crypto.randomUUID(), {
    cookie: person.cookie,
  });
  expect(response.status).toBe(404);
});

test("an id that isn't a UUID is a 422", async () => {
  const person = await createSecurePerson();
  const response = await disconnect("not-a-uuid", { cookie: person.cookie });
  expect(response.status).toBe(422);
});

test("a foreign Origin is a 403 and the grant stays", async () => {
  const { person, grant } = await connect();
  const response = await disconnect(grant.id, {
    cookie: person.cookie,
    origin: "https://evil.example",
  });
  expect(response.status).toBe(403);
  expect(await storeFor(person.ownerId).listMcpGrants()).toHaveLength(1);
});

test("signed out, Disconnect is refused and nothing changes", async () => {
  const { person, grant } = await connect();
  const response = await disconnect(grant.id, {});
  expect([302, 401, 403]).toContain(response.status);
  expect(await storeFor(person.ownerId).listMcpGrants()).toHaveLength(1);
});

test("the no-JavaScript confirmation names the approval and posts back to Profile", async () => {
  const { person, grant } = await connect("Claude Code");
  const response = await get(
    `/profile/connected-applications/${grant.id}`,
    person.cookie,
  );
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('Disconnect <span dir="auto">Claude Code</span>?');
  expect(html).toContain('name="intent" value="disconnect-application"');
  expect(html).toContain(`name="grantId" value="${grant.id}"`);
  expect(html).toContain('action="/profile"');
  expect(html).toContain('href="/profile"');
});

test("the confirmation is a 404 for another person's grant, a made-up id or a non-UUID", async () => {
  const { grant } = await connect();
  const stranger = await createSecurePerson();
  for (const id of [grant.id, crypto.randomUUID(), "nope"]) {
    const response = await get(
      `/profile/connected-applications/${id}`,
      stranger.cookie,
    );
    expect(response.status).toBe(404);
  }
});

test("the confirmation for a grant that is already disconnected goes back to Profile", async () => {
  const { person, grant } = await connect();
  await disconnect(grant.id, { cookie: person.cookie });
  const response = await get(
    `/profile/connected-applications/${grant.id}`,
    person.cookie,
  );
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe("/profile");
});

function fakeOauth(revokeGrant: OAuthHelpers["revokeGrant"]): OAuthHelpers {
  // Only `revokeGrant` is reached by `disconnectGrant`.
  return { revokeGrant } as unknown as OAuthHelpers;
}

test("when the durable revoke fails, the provider is not touched and the error surfaces", async () => {
  const { person, grant } = await connect();
  const real = storeFor(person.ownerId);
  const revokeGrant = vi.fn(() => Promise.resolve());
  const failing = new Proxy(real, {
    get(target, property) {
      if (property === "revokeMcpGrant") {
        return () => Promise.reject(new Error("store down"));
      }
      return Reflect.get(target, property) as unknown;
    },
  });
  await expect(
    disconnectGrant({
      user: failing,
      ownerId: person.ownerId,
      grantId: grant.id,
      oauth: fakeOauth(revokeGrant),
      requestId: "request-a",
    }),
  ).rejects.toBeDefined();
  expect(revokeGrant).not.toHaveBeenCalled();
  // Nothing was revoked, so the grant still works, and Profile still lists the row with its control.
  expect(await real.listMcpGrants()).toHaveLength(1);
  const html = await (await get("/profile", person.cookie)).text();
  expect(html).toContain("Claude Code");
  expect(html).toMatch(/aria-label="Disconnect Claude Code, approved /);
  expect(html).not.toContain("No connected apps");
});

test("when the provider cleanup fails after the durable revoke, the disconnect still holds and only a request id and code are logged", async () => {
  const { person, client, grant } = await connect();
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    lines.push(String(line));
  });
  try {
    const outcome = await disconnectGrant({
      user: storeFor(person.ownerId),
      ownerId: person.ownerId,
      grantId: grant.id,
      oauth: fakeOauth(() =>
        Promise.reject(new Error(`boom ${client.accessToken}`)),
      ),
      requestId: "request-b",
    });
    expect(outcome).toBe("disconnected");
  } finally {
    spy.mockRestore();
  }
  const logged = lines.find((line) =>
    line.includes("mcp_provider_cleanup_failed"),
  );
  expect(logged).toBeDefined();
  expect(JSON.parse(logged ?? "{}")).toEqual({
    event: "mcp_provider_cleanup_failed",
    requestId: "request-b",
    code: "Error",
  });
  expect(lines.join("\n")).not.toContain(client.accessToken);
  expect(lines.join("\n")).not.toContain(client.refreshToken);
  // The app grant is gone, so the token the provider still holds is refused.
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
  expect((await callMcp(client.accessToken, "tools/list")).status).toBe(401);
});
