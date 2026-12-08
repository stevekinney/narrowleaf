import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

type Store = ReturnType<typeof freshStore>;

function decode(secret: string): Uint8Array {
  const binary = atob(secret.replaceAll("-", "+").replaceAll("_", "/") + "=");
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function hexadecimal(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function storedSession(store: Store, sessionId: string) {
  return runInDurableObject(store, (_instance, state) =>
    state.storage.sql
      .exec<{
        secret_hash: string;
        expires_at: number;
        revoked_at: number | null;
      }>(
        "SELECT secret_hash, expires_at, revoked_at FROM sessions WHERE id = ?",
        sessionId,
      )
      .one(),
  );
}

describe("sessions", () => {
  it("verifies a created session and expires it in 30 days", async () => {
    const store = freshStore();
    const before = Date.now();
    const { sessionId, secret, expiresAt } = await store.createSession();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt - before).toBeGreaterThanOrEqual(2_592_000_000);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(2_592_000_000);
    expect(await store.verifySession(sessionId, secret)).toBe(true);
  });

  it("rejects the wrong secret, an unknown id and a malformed secret", async () => {
    const store = freshStore();
    const { sessionId } = await store.createSession();
    const other = await store.createSession();
    expect(await store.verifySession(sessionId, other.secret)).toBe(false);
    expect(await store.verifySession(crypto.randomUUID(), other.secret)).toBe(
      false,
    );
    for (const malformed of [
      "",
      "short",
      `${other.secret}=`,
      other.secret.slice(0, 42),
      `${other.secret}A`,
      `${other.secret.slice(0, 42)}!`,
    ]) {
      expect(await store.verifySession(other.sessionId, malformed)).toBe(false);
    }
  });

  it("rejects a revoked session and an expired one", async () => {
    const store = freshStore();
    const revoked = await store.createSession();
    await store.revokeSession(revoked.sessionId);
    expect(await store.verifySession(revoked.sessionId, revoked.secret)).toBe(
      false,
    );

    const expired = await store.createSession();
    await runInDurableObject(store, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE sessions SET expires_at = ? WHERE id = ?",
        Date.now() - 1,
        expired.sessionId,
      );
    });
    expect(await store.verifySession(expired.sessionId, expired.secret)).toBe(
      false,
    );
  });

  it("stores the SHA-256 of the 32 raw bytes as lowercase hexadecimal", async () => {
    const store = freshStore();
    const { sessionId, secret } = await store.createSession();
    const bytes = decode(secret);
    expect(bytes.length).toBe(32);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const row = await storedSession(store, sessionId);
    expect(row.secret_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.secret_hash).toBe(hexadecimal(digest));
  });

  it("keeps the secret out of everything it stores", async () => {
    const store = freshStore();
    const { secret } = await store.createSession();
    const bytes = decode(secret);
    const forbidden = [
      secret,
      hexadecimal(bytes),
      btoa(String.fromCharCode(...bytes)),
    ];
    const values = await runInDurableObject(store, (_instance, state) => {
      const tables = state.storage.sql
        .exec<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'",
        )
        .toArray();
      expect(tables.length).toBeGreaterThan(0);
      return tables.flatMap(({ name }) =>
        state.storage.sql
          .exec(`SELECT * FROM "${name}"`)
          .toArray()
          .flatMap((row) => Object.values(row)),
      );
    });
    for (const value of values) {
      if (typeof value === "string") {
        for (const secretText of forbidden) {
          expect(value).not.toContain(secretText);
        }
      }
      if (value instanceof ArrayBuffer) {
        expect(hexadecimal(new Uint8Array(value))).not.toBe(hexadecimal(bytes));
      }
    }
  });

  it("bumps the version for a create and the first revoke only", async () => {
    const store = freshStore();
    const start = await store.getVersion();
    const { sessionId } = await store.createSession();
    expect(await store.getVersion()).toBe(start + 1);
    await store.revokeSession(sessionId);
    expect(await store.getVersion()).toBe(start + 2);
    await store.revokeSession(sessionId);
    expect(await store.getVersion()).toBe(start + 2);
    await store.revokeSession(crypto.randomUUID());
    expect(await store.getVersion()).toBe(start + 2);
  });

  it("writes nothing when it verifies", async () => {
    const store = freshStore();
    const { sessionId, secret } = await store.createSession();
    const version = await store.getVersion();
    await store.verifySession(sessionId, secret);
    await store.verifySession(sessionId, "x");
    expect(await store.getVersion()).toBe(version);
  });
});
