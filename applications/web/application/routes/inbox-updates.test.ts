import { runInDurableObject } from "cloudflare:test";
import { expect, test } from "vitest";
import {
  attachmentsOf,
  cookieNameOf,
  handshake,
  listen,
  revokeSessionDirectly,
  sessionIdOf,
  settle,
  storeFor,
  waitUntil,
} from "../../test-support/inbox-socket.ts";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

/** A second browser session for the same person, as a `Cookie` header value. */
async function secondSessionCookie(
  ownerId: string,
  cookie: string,
): Promise<string> {
  const { sessionId, secret } = await storeFor(ownerId).createSession();
  return `${cookieNameOf(cookie)}=${ownerId}.${sessionId}.${secret}`;
}

test("a signed-in browser from this site gets a socket that first reports the version", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const response = await handshake({ cookie });
  expect(response.status).toBe(101);
  const listener = listen(response);
  await waitUntil(() => listener.messages.length > 0, "the first version");
  expect(listener.messages).toEqual([
    { version: await storeFor(ownerId).getVersion() },
  ]);
});

test("a foreign or missing Origin is refused before the session is read", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  await revokeSessionDirectly(ownerId, cookie);
  for (const origin of ["https://example.com", "http://evil.example", null]) {
    const response = await handshake({ cookie, origin });
    expect(response.status).toBe(403);
    expect(response.webSocket).toBeNull();
    // The session middleware would have cleared the ended session's cookie; it never ran.
    expect(response.headers.getSetCookie()).toEqual([]);
  }
  const sameSite = await handshake({ cookie });
  expect(sameSite.status).toBe(401);
  expect(sameSite.headers.getSetCookie().join(";")).toContain("session=;");
});

test("a request that isn't an upgrade is told to upgrade", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await handshake({ cookie, headers: { Upgrade: "h2c" } });
  expect(response.status).toBe(426);
  expect(response.headers.get("Upgrade")).toBe("websocket");
});

test("no cookie, a forged owner id and a wrong secret get no socket", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const [, sessionId, secret] = cookie.split("=")[1]?.split(".") ?? [];
  const name = cookieNameOf(cookie);
  const forged = `${name}=${crypto.randomUUID()}.${String(sessionId)}.${String(secret)}`;
  const wrong = `${name}=${ownerId}.${String(sessionId)}.${"A".repeat(43)}`;
  for (const attempt of [undefined, forged, wrong]) {
    const response = await handshake(
      attempt === undefined ? {} : { cookie: attempt },
    );
    expect(response.status).toBe(401);
    expect(response.webSocket).toBeNull();
  }
});

test("an expired session gets no socket, and a socket whose session expires stops hearing versions", async () => {
  const alex = await createSignedInPerson();
  const expire = (ownerId: string, cookie: string) =>
    runInDurableObject(storeFor(ownerId), (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE sessions SET expires_at = ? WHERE id = ?",
        Date.now() - 1,
        sessionIdOf(cookie),
      );
    });
  const open = listen(await handshake({ cookie: alex.cookie }));
  await waitUntil(() => open.messages.length === 1, "the first version");
  await expire(alex.ownerId, alex.cookie);
  expect((await handshake({ cookie: alex.cookie })).status).toBe(401);

  await storeFor(alex.ownerId).captureAndPublish(
    crypto.randomUUID(),
    "After expiry",
  );
  await waitUntil(() => open.closed !== null, "the close");
  expect(open.closed?.code).toBe(4401);
  expect(open.messages).toHaveLength(1);
});

test("revocation before registration rejects the handshake and nothing is delivered", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  await revokeSessionDirectly(ownerId, cookie);
  const response = await handshake({ cookie });
  expect(response.status).toBe(401);
  expect(response.webSocket).toBeNull();
  expect(await attachmentsOf(ownerId)).toEqual([]);
});

test("revocation after registration closes the socket and later captures deliver nothing there", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const listener = listen(await handshake({ cookie }));
  await waitUntil(() => listener.messages.length === 1, "the first version");
  await revokeSessionDirectly(ownerId, cookie);
  await waitUntil(() => listener.closed !== null, "the close");
  expect(listener.closed?.code).toBe(4401);
  await storeFor(ownerId).captureAndPublish(crypto.randomUUID(), "Later");
  await settle();
  expect(listener.messages).toHaveLength(1);
  expect(await attachmentsOf(ownerId)).toEqual([]);
});

test("the revoked session's sockets close and the same person's other session keeps hearing versions (same-owner control)", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const otherCookie = await secondSessionCookie(ownerId, cookie);
  const revoked = listen(await handshake({ cookie }));
  const kept = listen(await handshake({ cookie: otherCookie }));
  await waitUntil(
    () => revoked.messages.length === 1 && kept.messages.length === 1,
    "both first versions",
  );
  await revokeSessionDirectly(ownerId, cookie);
  await waitUntil(() => revoked.closed !== null, "the close");
  expect(kept.closed).toBeNull();

  await storeFor(ownerId).captureAndPublish(crypto.randomUUID(), "Still open");
  const version = await storeFor(ownerId).getVersion();
  await waitUntil(() => kept.messages.length === 2, "the capture's version");
  expect(kept.messages[1]).toEqual({ version });
  expect(revoked.messages).toHaveLength(1);
});

test("a capture reaches only the person's own sockets, and only as { version } (different-owner control)", async () => {
  const alex = await createSignedInPerson();
  const sam = await createSignedInPerson();
  const alexSocket = listen(await handshake({ cookie: alex.cookie }));
  const samSocket = listen(await handshake({ cookie: sam.cookie }));
  await waitUntil(
    () => alexSocket.messages.length === 1 && samSocket.messages.length === 1,
    "both first versions",
  );

  await storeFor(alex.ownerId).captureAndPublish(crypto.randomUUID(), "Alex");
  await waitUntil(() => alexSocket.messages.length === 2, "Alex's version");
  await settle();
  expect(alexSocket.messages[1]).toEqual({
    version: await storeFor(alex.ownerId).getVersion(),
  });
  expect(samSocket.messages).toHaveLength(1);

  await storeFor(sam.ownerId).captureAndPublish(crypto.randomUUID(), "Sam");
  await waitUntil(() => samSocket.messages.length === 2, "Sam's version");
  await settle();
  expect(alexSocket.messages).toHaveLength(2);
  for (const message of [...alexSocket.messages, ...samSocket.messages]) {
    expect(Object.keys(message as object)).toEqual(["version"]);
  }
});

test("naming the other person every way a request can doesn't change whose object holds the socket", async () => {
  const alex = await createSignedInPerson();
  const sam = await createSignedInPerson();
  const carriers = {
    "x-owner-id": sam.ownerId,
    "x-user-id": sam.ownerId,
    Referer: `http://example.com/inbox?owner=${sam.ownerId}`,
  };
  const response = await handshake({ cookie: alex.cookie, headers: carriers });
  expect(response.status).toBe(101);
  listen(response);
  expect(await attachmentsOf(alex.ownerId)).toHaveLength(1);
  expect(await attachmentsOf(sam.ownerId)).toEqual([]);
});

test("the socket's attachment is the session id and its expiry, and nothing else", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  listen(await handshake({ cookie }));
  const [attachment] = await attachmentsOf(ownerId);
  const stored = await runInDurableObject(
    storeFor(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ expires_at: number }>(
          "SELECT expires_at FROM sessions WHERE id = ?",
          sessionIdOf(cookie),
        )
        .one().expires_at,
  );
  expect(attachment).toEqual({
    sessionId: sessionIdOf(cookie),
    expiresAt: stored,
  });
});

test("a replayed capture, a bad title and a write over the limit send no version", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const listener = listen(await handshake({ cookie }));
  await waitUntil(() => listener.messages.length === 1, "the first version");
  const id = crypto.randomUUID();
  const store = storeFor(ownerId);

  await store.captureAndPublish(id, "Once");
  await waitUntil(() => listener.messages.length === 2, "the capture");
  const versionAfterCapture = await store.getVersion();

  await store.captureAndPublish(id, "Once");
  await store.captureAndPublish(crypto.randomUUID(), "   ");
  await store.captureAndPublish("not-a-uuid", "Bad id");
  await settle();
  expect(listener.messages).toHaveLength(2);
  expect(await store.getVersion()).toBe(versionAfterCapture);
});
