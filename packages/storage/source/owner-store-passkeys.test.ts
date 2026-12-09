import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { NewPasskey } from "./owner-store.ts";

const owner = { userId: "user-1", displayName: "Alex", timeZone: "UTC" };

function freshStore() {
  return environment.OWNER_STORE.getByName(crypto.randomUUID());
}

function passkey(overrides: Partial<NewPasskey> = {}): NewPasskey {
  return {
    credentialId: "credential-1",
    publicKey: new Uint8Array([1, 2, 3, 4]),
    counter: 0,
    transports: ["internal", "hybrid"],
    aaguid: "aaguid-1",
    name: "Laptop",
    lastUsedAt: null,
    ...overrides,
  };
}

async function storeWithPasskey(overrides: Partial<NewPasskey> = {}) {
  const store = freshStore();
  await store.initializeOwner(owner, passkey(overrides));
  return store;
}

describe("getPasskey", () => {
  it("returns the stored passkey with its key bytes and transports", async () => {
    const store = await storeWithPasskey({ counter: 7 });
    const stored = await store.getPasskey("credential-1");
    expect(stored).toMatchObject({
      credentialId: "credential-1",
      counter: 7,
      transports: ["internal", "hybrid"],
      aaguid: "aaguid-1",
      name: "Laptop",
      lastUsedAt: null,
    });
    expect(stored?.publicKey).toBeInstanceOf(Uint8Array);
    expect(Array.from(stored?.publicKey ?? [])).toEqual([1, 2, 3, 4]);
    expect(typeof stored?.createdAt).toBe("number");
  });

  it("reads transports that aren't a JSON array of strings as none", async () => {
    const store = await storeWithPasskey();
    for (const text of ["not json", '{"a":1}', '["internal", 3]']) {
      await runInDurableObject(store, (_instance, state) => {
        state.storage.sql.exec("UPDATE passkeys SET transports = ?", text);
      });
      expect((await store.getPasskey("credential-1"))?.transports).toEqual([]);
    }
  });

  it("returns null for an unknown id and doesn't bump the version", async () => {
    const store = await storeWithPasskey();
    const before = await store.getVersion();
    expect(await store.getPasskey("missing")).toBeNull();
    expect(await store.getVersion()).toBe(before);
  });
});

describe("recordPasskeyUse", () => {
  it("sets the counter and the last use and bumps the version once", async () => {
    const store = await storeWithPasskey();
    const before = await store.getVersion();
    const started = Date.now();
    await store.recordPasskeyUse("credential-1", 5);
    const stored = await store.getPasskey("credential-1");
    expect(stored?.counter).toBe(5);
    expect(stored?.lastUsedAt).toBeGreaterThanOrEqual(started);
    expect(await store.getVersion()).toBe(before + 1);
  });

  it("keeps the highest counter when an older sign-in finishes last", async () => {
    const store = await storeWithPasskey();
    await store.recordPasskeyUse("credential-1", 5);
    const before = await store.getVersion();
    await store.recordPasskeyUse("credential-1", 3);
    const stored = await store.getPasskey("credential-1");
    expect(stored?.counter).toBe(5);
    expect(stored?.lastUsedAt).not.toBeNull();
    expect(await store.getVersion()).toBe(before + 1);
  });

  it("changes nothing for an unknown id", async () => {
    const store = await storeWithPasskey();
    const before = await store.getVersion();
    await store.recordPasskeyUse("missing", 9);
    expect(await store.getVersion()).toBe(before);
    expect(await store.getPasskey("credential-1")).toMatchObject({
      counter: 0,
      lastUsedAt: null,
    });
  });
});
