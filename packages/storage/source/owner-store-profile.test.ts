import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { NewPasskey } from "./owner-store.ts";

const owner = { userId: "user-1", displayName: "Alex", timeZone: "UTC" };

function passkey(credentialId: string, name = "Laptop"): NewPasskey {
  return {
    credentialId,
    publicKey: new Uint8Array([1, 2, 3, 4]),
    counter: 0,
    transports: [],
    aaguid: "00000000-0000-0000-0000-000000000000",
    name,
    lastUsedAt: null,
  };
}

async function storeWith(...credentialIds: string[]) {
  const store = environment.OWNER_STORE.getByName(crypto.randomUUID());
  const [first, ...others] = credentialIds;
  await store.initializeOwner(
    owner,
    first === undefined ? undefined : passkey(first),
  );
  for (const credentialId of others) {
    await store.addPasskey(passkey(credentialId));
  }
  return store;
}

function writeLimitRows(store: ReturnType<typeof environment.OWNER_STORE.get>) {
  return runInDurableObject(store, (_instance, state) =>
    state.storage.sql
      .exec<{ count: number }>("SELECT count FROM write_limit")
      .toArray(),
  );
}

describe("renameProfile", () => {
  it("changes nothing for an empty name or one of 81 graphemes", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    expect(await store.renameProfile("   ")).toEqual({ error: "empty" });
    expect(await store.renameProfile("a".repeat(81))).toEqual({
      error: "too-long",
    });
    expect((await store.getProfile())?.displayName).toBe("Alex");
    expect(await store.getVersion()).toBe(before);
  });

  it("saves the normalized name and bumps the version by one", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    // "e" and a combining acute accent, with spaces around: NFC and trim.
    expect(await store.renameProfile("  Aléx  ")).toEqual({
      displayName: "Aléx",
    });
    expect((await store.getProfile())?.displayName).toBe("Aléx");
    expect(await store.getVersion()).toBe(before + 1);
  });

  it("accepts exactly 80 graphemes", async () => {
    const store = await storeWith("one");
    const name = "a".repeat(80);
    expect(await store.renameProfile(name)).toEqual({ displayName: name });
  });
});

describe("listPasskeys", () => {
  it("lists oldest first, in the order they were added", async () => {
    const store = await storeWith("zulu", "alpha", "mike");
    const listed = await store.listPasskeys();
    expect(listed.map((entry) => entry.credentialId)).toEqual([
      "zulu",
      "alpha",
      "mike",
    ]);
    expect(listed[0]).toEqual({
      credentialId: "zulu",
      name: "Laptop",
      createdAt: expect.any(Number) as number,
      lastUsedAt: null,
    });
  });

  it("orders by creation time before insertion order", async () => {
    const store = await storeWith("first", "second");
    await runInDurableObject(store, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE passkeys SET created_at = 1 WHERE credential_id = 'second'",
      );
    });
    const listed = await store.listPasskeys();
    expect(listed.map((entry) => entry.credentialId)).toEqual([
      "second",
      "first",
    ]);
  });
});

describe("removePasskey", () => {
  it("keeps the only passkey and doesn't change the version", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    expect(await store.removePasskey("one")).toEqual({ status: 409 });
    expect(await store.listPasskeys()).toHaveLength(1);
    expect(await store.getVersion()).toBe(before);
  });

  it("answers 404 for an id that isn't here, even with one passkey", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    expect(await store.removePasskey("nobody")).toEqual({ status: 404 });
    expect(await store.getVersion()).toBe(before);
  });

  it("removes one of two, leaves the other and bumps the version by one", async () => {
    const store = await storeWith("one", "two");
    const before = await store.getVersion();
    expect(await store.removePasskey("one")).toEqual({ removed: true });
    expect(
      (await store.listPasskeys()).map((entry) => entry.credentialId),
    ).toEqual(["two"]);
    expect(await store.getVersion()).toBe(before + 1);
    expect(await store.removePasskey("one")).toEqual({ status: 404 });
  });
});

describe("addPasskey", () => {
  it("adds the row and bumps the version by one", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    await store.addPasskey(passkey("two", "Phone"));
    expect(await store.getVersion()).toBe(before + 1);
    const stored = await store.getPasskey("two");
    expect(stored?.name).toBe("Phone");
    expect(typeof stored?.createdAt).toBe("number");
  });

  it("throws for a duplicate credential id and changes nothing", async () => {
    const store = await storeWith("one");
    const before = await store.getVersion();
    // Called inside the object: a throw sent over RPC would also log an uncaught exception.
    await runInDurableObject(store, (instance) => {
      expect(() => {
        instance.addPasskey(passkey("one", "Other"));
      }).toThrow(/UNIQUE/);
    });
    expect(await store.getVersion()).toBe(before);
    expect((await store.getPasskey("one"))?.name).toBe("Laptop");
    expect(await store.listPasskeys()).toHaveLength(1);
  });
});

describe("profile and passkey writes", () => {
  it("leave the write limit alone", async () => {
    const store = await storeWith("one");
    await store.renameProfile("Blair");
    await store.addPasskey(passkey("two"));
    await store.removePasskey("one");
    expect(await writeLimitRows(store)).toEqual([]);
  });
});
