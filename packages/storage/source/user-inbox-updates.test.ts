import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { sessionEndedCloseCode, sessionHeaderName } from "./inbox-updates.ts";

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

function upgrade(store: Store, sessionId: string): Promise<Response> {
  return store.fetch("https://user.internal/inbox/updates", {
    headers: { Upgrade: "websocket", [sessionHeaderName]: sessionId },
  });
}

type Listener = {
  messages: unknown[];
  closed: { code: number } | null;
};

function listen(response: Response): Listener {
  const { webSocket } = response;
  if (webSocket === null)
    throw new Error(`No socket: ${String(response.status)}.`);
  webSocket.accept();
  const listener: Listener = { messages: [], closed: null };
  webSocket.addEventListener("message", (event) => {
    listener.messages.push(JSON.parse(String(event.data)));
  });
  webSocket.addEventListener("close", (event) => {
    listener.closed = { code: event.code };
  });
  return listener;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

function expire(store: Store, sessionId: string) {
  return runInDurableObject(store, (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE sessions SET expires_at = ? WHERE id = ?",
      Date.now() - 1,
      sessionId,
    );
  });
}

describe("the Inbox update socket", () => {
  it("registers for an active session, sends the current version first and keeps only the session id and expiry", async () => {
    const store = freshStore();
    const { sessionId, expiresAt } = await store.createSession();
    const response = await upgrade(store, sessionId);
    expect(response.status).toBe(101);
    const listener = listen(response);
    await settle();
    expect(listener.messages).toEqual([{ version: await store.getVersion() }]);
    const attachments = await runInDurableObject(store, (_instance, state) =>
      state
        .getWebSockets()
        .map((socket): unknown => socket.deserializeAttachment()),
    );
    expect(attachments).toEqual([{ sessionId, expiresAt }]);
  });

  it("refuses a request that isn't an upgrade, a malformed id, an unknown session, a revoked one and an expired one", async () => {
    const store = freshStore();
    const revoked = await store.createSession();
    await store.revokeSession(revoked.sessionId);
    const expired = await store.createSession();
    await expire(store, expired.sessionId);
    const plain = await store.fetch("https://user.internal/inbox/updates", {
      headers: { [sessionHeaderName]: revoked.sessionId },
    });
    expect(plain.status).toBe(426);
    for (const sessionId of [
      "not-a-uuid",
      crypto.randomUUID(),
      revoked.sessionId,
      expired.sessionId,
    ]) {
      const response = await upgrade(store, sessionId);
      expect(response.status).toBe(401);
      expect(response.webSocket).toBeNull();
    }
    const none = await runInDurableObject(store, (_instance, state) =>
      state.getWebSockets(),
    );
    expect(none).toEqual([]);
  });

  it("captureAndPublish tells open sockets once for a change, and never for a replay, a bad title or a bad id", async () => {
    const store = freshStore();
    const { sessionId } = await store.createSession();
    const listener = listen(await upgrade(store, sessionId));
    await settle();
    const id = crypto.randomUUID();

    expect(await store.captureAndPublish(id, "First")).toHaveProperty("task");
    await settle();
    const version = await store.getVersion();
    expect(listener.messages).toEqual([{ version: version - 1 }, { version }]);

    await store.captureAndPublish(id, "First");
    await store.captureAndPublish(id, "Changed title is ignored");
    await store.captureAndPublish(crypto.randomUUID(), "   ");
    await store.captureAndPublish("nope", "Bad id");
    await settle();
    expect(listener.messages).toHaveLength(2);
    expect(await store.getVersion()).toBe(version);
  });

  it("publishInboxVersion reports how many sockets it reached and closes an expired session's instead", async () => {
    const store = freshStore();
    const live = await store.createSession();
    const old = await store.createSession();
    const kept = listen(await upgrade(store, live.sessionId));
    const dropped = listen(await upgrade(store, old.sessionId));
    await settle();
    await expire(store, old.sessionId);

    expect(await store.publishInboxVersion()).toBe(1);
    await settle();
    expect(kept.messages).toHaveLength(2);
    expect(dropped.messages).toHaveLength(1);
    expect(dropped.closed?.code).toBe(sessionEndedCloseCode);
    expect(kept.closed).toBeNull();
  });

  it("revoking a session closes its sockets and no one else's", async () => {
    const store = freshStore();
    const first = await store.createSession();
    const second = await store.createSession();
    const closing = listen(await upgrade(store, first.sessionId));
    const staying = listen(await upgrade(store, second.sessionId));
    await store.revokeSession(first.sessionId);
    await settle();
    expect(closing.closed?.code).toBe(sessionEndedCloseCode);
    expect(staying.closed).toBeNull();
    await store.captureAndPublish(crypto.randomUUID(), "After");
    await settle();
    expect(closing.messages).toHaveLength(1);
    expect(staying.messages).toHaveLength(2);
  });

  it("another person's object holds none of these sockets (different-owner control)", async () => {
    const alex = freshStore();
    const sam = freshStore();
    const alexSession = await alex.createSession();
    const samSession = await sam.createSession();
    const alexSocket = listen(await upgrade(alex, alexSession.sessionId));
    const samSocket = listen(await upgrade(sam, samSession.sessionId));
    // Alex's session id means nothing on Sam's object.
    expect((await upgrade(sam, alexSession.sessionId)).status).toBe(401);
    await alex.captureAndPublish(crypto.randomUUID(), "Alex only");
    await settle();
    expect(alexSocket.messages).toHaveLength(2);
    expect(samSocket.messages).toHaveLength(1);
  });
});
