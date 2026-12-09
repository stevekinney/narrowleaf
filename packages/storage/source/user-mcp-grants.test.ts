import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

const bindingHash = "a".repeat(64);
const authorizationUrl = "/authorize?client_id=one&state=abc";

/** An approval the way the consent route makes one: pending consent, then approve. */
async function approve(
  store: Store,
  scopes: ("mcp:read" | "mcp:capture")[],
  clientName = "Claude Code",
): Promise<string> {
  const { reference } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  const approved = await store.approvePendingConsent(reference, bindingHash, {
    clientName,
    scopes,
  });
  if (approved === null) throw new Error("The consent wasn't live.");
  return approved.grantId;
}

function setPendingExpiry(store: Store, expiresAt: number): Promise<void> {
  return runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE mcp_pending_consents SET expires_at = ?",
      expiresAt,
    );
  });
}

function countRows(store: Store, table: string): Promise<number> {
  return runInDurableObject(
    store,
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(`SELECT count(*) AS total FROM ${table}`)
        .one().total,
  );
}

test("a pending consent holds the validated URL, is bound to one browser and works once", async () => {
  const store = freshStore();
  const { reference, expiresAt } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  expect(expiresAt).toBeGreaterThan(Date.now());
  expect(await store.peekPendingConsent(reference, bindingHash)).toEqual({
    authorizationUrl,
  });
  expect(await store.peekPendingConsent(reference, "b".repeat(64))).toBeNull();
  expect(
    await store.consumePendingConsent(reference, "b".repeat(64)),
  ).toBeNull();
  expect(await store.consumePendingConsent(reference, bindingHash)).toEqual({
    authorizationUrl,
  });
  expect(await store.consumePendingConsent(reference, bindingHash)).toBeNull();
  expect(await store.peekPendingConsent(reference, bindingHash)).toBeNull();
});

test("an expired pending consent is gone for peeking, consuming and approving", async () => {
  const store = freshStore();
  const { reference } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  await setPendingExpiry(store, Date.now() - 1);
  expect(await store.peekPendingConsent(reference, bindingHash)).toBeNull();
  expect(await store.consumePendingConsent(reference, bindingHash)).toBeNull();
  const approved = await store.approvePendingConsent(reference, bindingHash, {
    clientName: "Late",
    scopes: ["mcp:read"],
  });
  expect(approved).toBeNull();
  expect(await store.listMcpGrants()).toEqual([]);
});

test("approving consumes the reference, so a second approval never grants", async () => {
  const store = freshStore();
  const { reference } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  const grant = { clientName: "Claude Code", scopes: ["mcp:read" as const] };
  const first = await store.approvePendingConsent(
    reference,
    bindingHash,
    grant,
  );
  expect(first?.authorizationUrl).toBe(authorizationUrl);
  expect(
    await store.approvePendingConsent(reference, bindingHash, grant),
  ).toBeNull();
  expect(await store.listMcpGrants()).toHaveLength(1);
});

test("denying consumes the reference and makes no grant", async () => {
  const store = freshStore();
  const { reference } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  expect(
    await store.consumePendingConsent(reference, bindingHash),
  ).not.toBeNull();
  expect(await store.listMcpGrants()).toEqual([]);
});

test("a person keeps at most 20 live pending consents, and expired ones are swept", async () => {
  const store = freshStore();
  for (let index = 0; index < 25; index += 1) {
    await store.createPendingConsent({ authorizationUrl, bindingHash });
  }
  expect(await countRows(store, "mcp_pending_consents")).toBe(20);
  await setPendingExpiry(store, Date.now() - 1);
  await store.createPendingConsent({ authorizationUrl, bindingHash });
  expect(await countRows(store, "mcp_pending_consents")).toBe(1);
});

test("approvals are separate rows even for the same client name, newest first", async () => {
  const store = freshStore();
  const first = await approve(store, ["mcp:read"]);
  const second = await approve(store, ["mcp:read", "mcp:capture"]);
  expect(first).not.toBe(second);
  const listed = await store.listMcpGrants();
  expect(listed.map((grant) => grant.clientName)).toEqual([
    "Claude Code",
    "Claude Code",
  ]);
  expect(new Set(listed.map((grant) => grant.id))).toEqual(
    new Set([first, second]),
  );
  expect(listed.find((grant) => grant.id === second)?.scopes).toEqual([
    "mcp:read",
    "mcp:capture",
  ]);
});

test("an approval with no scope is refused", async () => {
  const store = freshStore();
  const { reference } = await store.createPendingConsent({
    authorizationUrl,
    bindingHash,
  });
  const approved = await store.approvePendingConsent(reference, bindingHash, {
    clientName: "Nobody",
    scopes: [],
  });
  expect(approved).toBeNull();
  expect(await store.peekPendingConsent(reference, bindingHash)).not.toBeNull();
});

test("revoking one grant leaves the others, and a repeat is stable and bumps nothing", async () => {
  const store = freshStore();
  const kept = await approve(store, ["mcp:capture"]);
  const gone = await approve(store, ["mcp:capture"]);
  const first = await store.revokeMcpGrant(gone);
  expect(first).toEqual({ revoked: true, providerGrantId: null });
  const version = await store.getVersion();
  expect(await store.revokeMcpGrant(gone)).toEqual({
    revoked: false,
    providerGrantId: null,
  });
  expect(await store.getVersion()).toBe(version);
  expect((await store.listMcpGrants()).map((grant) => grant.id)).toEqual([
    kept,
  ]);
  expect(await store.getMcpGrant(gone)).toMatchObject({ revoked: true });
});

test("revoking an id this person doesn't hold is unknown and changes nothing", async () => {
  const mine = freshStore();
  const theirs = freshStore();
  const grantId = await approve(theirs, ["mcp:read"]);
  const version = await mine.getVersion();
  expect(await mine.revokeMcpGrant(grantId)).toBeNull();
  expect(await mine.getVersion()).toBe(version);
  expect(await theirs.listMcpGrants()).toHaveLength(1);
});

test("the provider grant binds once, to the first provider grant, and never after a revoke", async () => {
  const store = freshStore();
  const grantId = await approve(store, ["mcp:read"]);
  expect(await store.linkMcpProviderGrant(grantId, "provider-1")).toBe(
    "linked",
  );
  expect(await store.linkMcpProviderGrant(grantId, "provider-1")).toBe(
    "already-linked",
  );
  expect(await store.linkMcpProviderGrant(grantId, "provider-2")).toBe(
    "refused",
  );
  expect(await store.isMcpGrantLinked(grantId, "provider-1")).toBe(true);
  expect(await store.isMcpGrantLinked(grantId, "provider-2")).toBe(false);
  expect(await store.revokeMcpGrant(grantId)).toEqual({
    revoked: true,
    providerGrantId: "provider-1",
  });
  expect(await store.isMcpGrantLinked(grantId, "provider-1")).toBe(false);
});

test("a grant revoked before its first exchange can't bind a provider grant", async () => {
  const store = freshStore();
  const grantId = await approve(store, ["mcp:read"]);
  await store.revokeMcpGrant(grantId);
  expect(await store.linkMcpProviderGrant(grantId, "provider-1")).toBe(
    "refused",
  );
  expect(await store.linkMcpProviderGrant("unknown", "provider-1")).toBe(
    "refused",
  );
});

test("listing needs mcp:read, and the scope comes from the stored grant", async () => {
  const store = freshStore();
  await store.captureToInbox(crypto.randomUUID(), "First");
  const captureOnly = await approve(store, ["mcp:capture"]);
  const readOnly = await approve(store, ["mcp:read"]);
  expect(
    await store.listInboxForGrant(captureOnly, { cursor: null, limit: 20 }),
  ).toEqual({
    status: 403,
  });
  const page = await store.listInboxForGrant(readOnly, {
    cursor: null,
    limit: 20,
  });
  expect(page).toMatchObject({ total: 1 });
  expect(
    await store.listInboxForGrant("unknown", { cursor: null, limit: 20 }),
  ).toEqual({
    status: 401,
  });
});

test("listing uses the Inbox's own paging and leaves out captures that have a next action", async () => {
  const store = freshStore();
  const readOnly = await approve(store, ["mcp:read"]);
  const ids: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const id = crypto.randomUUID();
    ids.push(id);
    await store.captureToInbox(id, `Task ${String(index)}`);
  }
  const linked = ids[0];
  if (linked === undefined) throw new Error("No capture.");
  await store.clarifyCapture(crypto.randomUUID(), "Do it");
  await store.clarifyCapture(linked, "Do it");
  const direct = await store.listInbox({ cursor: null, limit: 1 });
  const viaGrant = await store.listInboxForGrant(readOnly, {
    cursor: null,
    limit: 1,
  });
  expect(viaGrant).toEqual(direct);
  if (!("items" in viaGrant)) throw new Error("The list was refused.");
  expect(viaGrant.items.map((item) => item.id)).not.toContain(linked);
  expect(viaGrant.nextCursor).not.toBeNull();
  const second = await store.listInboxForGrant(readOnly, {
    cursor: viaGrant.nextCursor,
    limit: 1,
  });
  expect(second).toEqual(
    await store.listInbox({ cursor: viaGrant.nextCursor, limit: 1 }),
  );
});

test("capture needs mcp:capture, replays the original on the same id and honors validation", async () => {
  const store = freshStore();
  const readOnly = await approve(store, ["mcp:read"]);
  const capturer = await approve(store, ["mcp:capture"]);
  const id = crypto.randomUUID();
  expect(await store.captureForGrant(readOnly, id, "Nope")).toEqual({
    status: 403,
  });
  expect(await store.inboxTotal()).toBe(0);

  const first = await store.captureForGrant(
    capturer,
    id,
    "  Call the plumber ",
  );
  if (!("task" in first)) throw new Error("The capture was refused.");
  expect(first.task.title).toBe("Call the plumber");
  const replay = await store.captureForGrant(capturer, id, "A different title");
  expect(replay).toEqual(first);
  expect(await store.inboxTotal()).toBe(1);

  expect(await store.captureForGrant(capturer, "not-a-uuid", "x")).toEqual({
    fieldErrors: { title: "invalid-id" },
  });
  expect(
    await store.captureForGrant(capturer, crypto.randomUUID(), "   "),
  ).toEqual({
    fieldErrors: { title: "empty" },
  });
});

test("a revoked grant does nothing, not even a replay, and bumps no version", async () => {
  const store = freshStore();
  const grantId = await approve(store, ["mcp:read", "mcp:capture"]);
  const id = crypto.randomUUID();
  await store.captureForGrant(grantId, id, "Before");
  await store.revokeMcpGrant(grantId);
  const version = await store.getVersion();
  expect(await store.captureForGrant(grantId, id, "Before")).toEqual({
    status: 401,
  });
  expect(
    await store.captureForGrant(grantId, crypto.randomUUID(), "After"),
  ).toEqual({
    status: 401,
  });
  expect(
    await store.listInboxForGrant(grantId, { cursor: null, limit: 20 }),
  ).toEqual({
    status: 401,
  });
  expect(await store.getVersion()).toBe(version);
  expect(await store.inboxTotal()).toBe(1);
});

test("a refused capture counts against no write limit and a real one counts once", async () => {
  const store = freshStore();
  const readOnly = await approve(store, ["mcp:read"]);
  const capturer = await approve(store, ["mcp:capture"]);
  await store.captureForGrant(readOnly, crypto.randomUUID(), "Nope");
  expect(await countRows(store, "write_limit")).toBe(0);
  await store.captureForGrant(capturer, crypto.randomUUID(), "Yes");
  const count = await runInDurableObject(
    store,
    (_instance, state) =>
      state.storage.sql
        .exec<{ count: number }>("SELECT count FROM write_limit")
        .one().count,
  );
  expect(count).toBe(1);
});

test("a capture at the write limit answers 429 through a grant, as the web does", async () => {
  const store = freshStore();
  const capturer = await approve(store, ["mcp:capture"]);
  await runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "INSERT OR REPLACE INTO write_limit (id, window_started_at, count) VALUES (1, ?, 120)",
      Date.now(),
    );
  });
  const result = await store.captureForGrant(
    capturer,
    crypto.randomUUID(),
    "Too many",
  );
  expect(result).toMatchObject({ status: 429 });
  expect(await store.inboxTotal()).toBe(0);
});

test("two people's grants never reach each other's Inbox", async () => {
  const alex = freshStore();
  const sam = freshStore();
  const alexGrant = await approve(alex, ["mcp:read", "mcp:capture"]);
  await alex.captureToInbox(crypto.randomUUID(), "Alex's secret");
  expect(
    await sam.listInboxForGrant(alexGrant, { cursor: null, limit: 20 }),
  ).toEqual({
    status: 401,
  });
  expect(
    await sam.captureForGrant(alexGrant, crypto.randomUUID(), "Into Sam"),
  ).toEqual({
    status: 401,
  });
  expect(await sam.inboxTotal()).toBe(0);
});
