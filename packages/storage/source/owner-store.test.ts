import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { NewPasskey } from "./owner-store.ts";

const owner = {
  userId: "user-1",
  displayName: "Alex",
  timeZone: "America/New_York",
};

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

async function count(
  store: ReturnType<typeof freshStore>,
  table: string,
): Promise<number> {
  return runInDurableObject(
    store,
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(`SELECT COUNT(*) AS total FROM ${table}`)
        .one().total,
  );
}

describe("OwnerStore", () => {
  it("starts empty with one metadata row", async () => {
    const store = freshStore();
    expect(await store.getVersion()).toBe(0);
    expect(await store.getProfile()).toBeNull();
    expect(await count(store, "metadata")).toBe(1);
  });

  it("writes the profile and bumps the version once", async () => {
    const store = freshStore();
    await store.initializeOwner(owner);
    expect(await store.getProfile()).toEqual(owner);
    expect(await store.getVersion()).toBe(1);
  });

  it("does nothing at all when the profile exists", async () => {
    const store = freshStore();
    await store.initializeOwner(owner);
    await store.initializeOwner(
      { userId: "user-2", displayName: "Sam", timeZone: "Asia/Tokyo" },
      passkey(),
    );
    expect(await store.getProfile()).toEqual(owner);
    expect(await count(store, "passkeys")).toBe(0);
    expect(await store.getVersion()).toBe(1);
  });

  it("writes the profile and the passkey in one version", async () => {
    const store = freshStore();
    await store.initializeOwner(owner, passkey({ lastUsedAt: 123 }));
    expect(await store.getProfile()).toEqual(owner);
    expect(await count(store, "passkeys")).toBe(1);
    expect(await store.getVersion()).toBe(1);
    const row = await runInDurableObject(store, (_instance, state) =>
      state.storage.sql
        .exec<{ transports: string; last_used_at: number | null }>(
          "SELECT transports, last_used_at FROM passkeys",
        )
        .one(),
    );
    expect(row.transports).toBe(JSON.stringify(["internal", "hybrid"]));
    expect(row.last_used_at).toBe(123);
  });

  it("stores a null last use as NULL", async () => {
    const store = freshStore();
    await store.initializeOwner(owner, passkey());
    const row = await runInDurableObject(store, (_instance, state) =>
      state.storage.sql
        .exec<{ last_used_at: number | null }>(
          "SELECT last_used_at FROM passkeys",
        )
        .one(),
    );
    expect(row.last_used_at).toBeNull();
  });

  it("stores only the bytes of a view with an offset", async () => {
    const store = freshStore();
    const buffer = new Uint8Array([9, 9, 1, 2, 3, 4, 9, 9]).buffer;
    const view = new Uint8Array(buffer, 2, 4);
    await store.initializeOwner(owner, passkey({ publicKey: view }));
    const stored = await runInDurableObject(store, (_instance, state) => {
      const row = state.storage.sql
        .exec<{ public_key: ArrayBuffer }>("SELECT public_key FROM passkeys")
        .one();
      return Array.from(new Uint8Array(row.public_key));
    });
    expect(stored).toEqual([1, 2, 3, 4]);
  });

  it("stores UTC for an unknown time zone", async () => {
    const store = freshStore();
    await store.initializeOwner({ ...owner, timeZone: "Not/AZone" });
    expect((await store.getProfile())?.timeZone).toBe("UTC");
  });

  it("keeps two objects separate", async () => {
    const first = freshStore();
    const second = freshStore();
    await first.initializeOwner(owner);
    expect(await second.getProfile()).toBeNull();
    expect(await second.getVersion()).toBe(0);
  });
});
