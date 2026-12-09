import type { NewPasskey } from "@narrowleaf/storage/owner-store";
import { env as environment } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../../test-support/signed-in-person.ts";
import {
  addPasskeyForOwner,
  type PasskeyDirectory,
  type PasskeyOwnerStore,
} from "./add-passkey-for-owner.ts";

function newPasskey(credentialId: string): NewPasskey {
  return {
    credentialId,
    publicKey: new Uint8Array([4, 5, 6]),
    counter: 0,
    transports: [],
    aaguid: "00000000-0000-0000-0000-000000000000",
    name: "Passkey",
    lastUsedAt: null,
  };
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function directory() {
  return environment.DIRECTORY.getByName("directory");
}

/** The real objects, with the calls a test wants to fail wrapped around them. */
function wrapped(
  ownerId: string,
  overrides: {
    addPasskey?: PasskeyOwnerStore["addPasskey"];
    getPasskey?: PasskeyOwnerStore["getPasskey"];
    linkIdentity?: PasskeyDirectory["linkIdentity"];
  },
) {
  const store = storeFor(ownerId);
  const real = directory();
  const ownerStore: PasskeyOwnerStore = {
    getPasskey: overrides.getPasskey ?? ((id) => store.getPasskey(id)),
    addPasskey:
      overrides.addPasskey ?? ((passkey) => store.addPasskey(passkey)),
  };
  const linking: PasskeyDirectory = {
    linkIdentity:
      overrides.linkIdentity ??
      ((provider, subject, userId) =>
        real.linkIdentity(provider, subject, userId)),
    unlinkIdentity: (provider, subject, userId) =>
      real.unlinkIdentity(provider, subject, userId),
  };
  return { ownerStore, directory: linking };
}

async function run(
  ownerId: string,
  credentialId: string,
  overrides: Parameters<typeof wrapped>[1],
) {
  return await addPasskeyForOwner({
    ...wrapped(ownerId, overrides),
    ownerId,
    passkey: newPasskey(credentialId),
    requestId: "test-request",
  });
}

async function expectOriginalCannotBeRemoved(
  ownerId: string,
  originalId: string,
) {
  expect(await storeFor(ownerId).removePasskey(originalId)).toEqual({
    status: 409,
  });
  expect(await storeFor(ownerId).listPasskeys()).toHaveLength(1);
  expect(await directory().findUser("passkey", originalId)).toBe(ownerId);
}

test("links the credential, then stores it", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  expect(await run(person.ownerId, "added-1", {})).toBe("added");
  expect(await storeFor(person.ownerId).listPasskeys()).toHaveLength(2);
  expect(await directory().findUser("passkey", "added-1")).toBe(person.ownerId);
});

test("a credential someone else holds writes nothing", async () => {
  const alex = await createSignedInPerson({ passkeys: 1 });
  const blair = await createSignedInPerson({ passkeys: 1 });
  await directory().linkIdentity("passkey", "shared-1", blair.ownerId);
  expect(await run(alex.ownerId, "shared-1", {})).toBe("taken");
  expect(await storeFor(alex.ownerId).getPasskey("shared-1")).toBeNull();
  expect(await directory().findUser("passkey", "shared-1")).toBe(blair.ownerId);
  await expectOriginalCannotBeRemoved(alex.ownerId, alex.passkeyIds[0] ?? "");
});

test("an insert whose answer is lost after it committed keeps the row and its link", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const store = storeFor(person.ownerId);
  const result = await run(person.ownerId, "lost-answer", {
    addPasskey: async (passkey) => {
      await store.addPasskey(passkey);
      throw new Error("the response never came back");
    },
  });
  expect(result).toBe("added");
  expect(await store.getPasskey("lost-answer")).not.toBeNull();
  expect(await directory().findUser("passkey", "lost-answer")).toBe(
    person.ownerId,
  );
});

test("an insert that failed leaves no counted passkey without a link, so the last working one stays", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  await expect(
    run(person.ownerId, "never-written", {
      addPasskey: () => Promise.reject(new Error("the object was overloaded")),
    }),
  ).rejects.toBeDefined();
  expect(await storeFor(person.ownerId).getPasskey("never-written")).toBeNull();
  expect(await directory().findUser("passkey", "never-written")).toBeNull();
  await expectOriginalCannotBeRemoved(
    person.ownerId,
    person.passkeyIds[0] ?? "",
  );
});

test("when the insert and the read after it both fail, only a harmless link is left", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  await expect(
    run(person.ownerId, "unknown-outcome", {
      addPasskey: () => Promise.reject(new Error("timed out")),
      getPasskey: () => Promise.reject(new Error("timed out again")),
    }),
  ).rejects.toBeDefined();
  expect(await directory().findUser("passkey", "unknown-outcome")).toBe(
    person.ownerId,
  );
  expect(
    await storeFor(person.ownerId).getPasskey("unknown-outcome"),
  ).toBeNull();
  await expectOriginalCannotBeRemoved(
    person.ownerId,
    person.passkeyIds[0] ?? "",
  );
});

test("a link whose answer is lost is taken back out before anything is stored", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  await expect(
    run(person.ownerId, "link-lost", {
      linkIdentity: async (provider, subject, userId) => {
        await directory().linkIdentity(provider, subject, userId);
        throw new Error("the response never came back");
      },
    }),
  ).rejects.toBeDefined();
  expect(await directory().findUser("passkey", "link-lost")).toBeNull();
  expect(await storeFor(person.ownerId).getPasskey("link-lost")).toBeNull();
  await expectOriginalCannotBeRemoved(
    person.ownerId,
    person.passkeyIds[0] ?? "",
  );
});
