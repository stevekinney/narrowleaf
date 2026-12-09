import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { describe, expect, test, vi } from "vitest";
import {
  developmentIdentity,
  testContext,
} from "../../../test-support/signed-in-person.ts";
import { parseSessionCookie } from "../session-cookie.ts";
import type { VerifiedIdentity } from "./provider.ts";
import { completeSignIn, findOrCreateUser } from "./sign-in.ts";

const input = (identity: VerifiedIdentity, testEnvironment = environment) => ({
  environment: testEnvironment,
  requestId: "test",
  identity,
});

function unknownIdentity(): VerifiedIdentity {
  const { provider, subject, displayName, timeZone } = developmentIdentity();
  return { provider, subject, displayName, timeZone };
}

const directory = () => environment.DIRECTORY.getByName("directory");
const storeOf = (userId: string) => environment.OWNER_STORE.getByName(userId);

function passkey() {
  return {
    credentialId: crypto.randomUUID(),
    publicKey: new Uint8Array([1, 2, 3]),
    counter: 0,
    transports: ["internal"],
    aaguid: "aaguid",
    name: "Laptop",
    lastUsedAt: null,
  };
}

function countPasskeys(userId: string): Promise<number> {
  return runInDurableObject(
    storeOf(userId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>("SELECT COUNT(*) AS total FROM passkeys")
        .one().total,
  );
}

describe("findOrCreateUser", () => {
  test("creates the profile, the Directory identity and the passkey", async () => {
    const identity = {
      ...developmentIdentity("Alex"),
      timeZone: "America/New_York",
      passkey: passkey(),
    };
    const result = await findOrCreateUser(input(identity));
    const userId = identity.newUser.userId;
    expect(result).toEqual({ userId });
    expect(await storeOf(userId).getProfile()).toEqual({
      userId,
      displayName: "Alex",
      timeZone: "America/New_York",
    });
    expect(await directory().findUser("development", identity.subject)).toBe(
      userId,
    );
    expect(await countPasskeys(userId)).toBe(1);
  });

  test("a second call with a different new id returns the first and creates nothing", async () => {
    const identity = developmentIdentity();
    const first = await findOrCreateUser(input(identity));
    const secondId = crypto.randomUUID();
    const second = await findOrCreateUser(
      input({ ...identity, newUser: { userId: secondId } }),
    );
    expect(second).toEqual(first);
    expect(await directory().hasUser(secondId)).toBe(false);
    expect(await storeOf(secondId).getProfile()).toBeNull();
  });

  test("an unknown identity without newUser is an unknown credential", async () => {
    const identity = unknownIdentity();
    const result = await findOrCreateUser(input(identity));
    expect(result).toEqual({ error: "unknown_credential" });
    expect(await directory().findUser("development", identity.subject)).toBe(
      null,
    );
  });

  test("a new id that isn't a UUID throws before anything is written", async () => {
    const identity = {
      ...developmentIdentity(),
      newUser: { userId: "not-a-uuid" },
    };
    await expect(findOrCreateUser(input(identity))).rejects.toThrow(
      "invalid_user_id",
    );
    expect(await directory().hasUser("not-a-uuid")).toBe(false);
    expect(await directory().findUser("development", identity.subject)).toBe(
      null,
    );
    expect(await storeOf("not-a-uuid").getProfile()).toBeNull();
  });
});

/** A namespace whose stub finds nobody on its first `findUser`, as if the other sign-up hadn't landed yet. */
function racingEnvironment(): Cloudflare.Env {
  const namespace = new Proxy(environment.DIRECTORY, {
    get(target, property) {
      if (property !== "getByName") return bound(target, property);
      return (name: string) => racingStub(target.getByName(name));
    },
  });
  return { ...environment, DIRECTORY: namespace };
}

function bound(target: object, property: string | symbol): unknown {
  const value: unknown = Reflect.get(target, property);
  return typeof value === "function" ? value.bind(target) : value;
}

function racingStub(stub: ReturnType<typeof directory>) {
  let calls = 0;
  return new Proxy(stub, {
    get(target, property) {
      if (property !== "findUser") {
        const value: unknown = Reflect.get(target, property);
        return value;
      }
      return (provider: string, subject: string) => {
        calls += 1;
        return calls === 1
          ? Promise.resolve(null)
          : target.findUser(provider, subject);
      };
    },
  });
}

test("two racing sign-ups end with the same person", async () => {
  const identity = developmentIdentity();
  const loser = { ...identity, newUser: { userId: crypto.randomUUID() } };
  const racing = racingEnvironment();
  const first = await findOrCreateUser(input(identity, racing));
  const second = await findOrCreateUser(input(loser, racing));
  expect(first).toEqual({ userId: identity.newUser.userId });
  expect(second).toEqual(first);
  expect(await directory().findUser("development", identity.subject)).toBe(
    identity.newUser.userId,
  );
  expect(await directory().hasUser(loser.newUser.userId)).toBe(false);
});

describe("completeSignIn", () => {
  const request = new Request("http://example.com/sign-in");

  test("sets a cookie whose session verifies", async () => {
    const identity = developmentIdentity();
    const result = await completeSignIn(identity, testContext(), {
      request,
      returnPath: null,
    });
    if ("error" in result) throw new Error(result.error);
    expect(result.ownerId).toBe(identity.newUser.userId);
    expect(result.redirectTo).toBe("/inbox");
    const cookie = result.setCookie.split(";")[0] ?? "";
    const parsed = parseSessionCookie(
      new Request("http://example.com/", { headers: { Cookie: cookie } }),
    );
    expect(parsed?.userId).toBe(result.ownerId);
    expect(
      await storeOf(result.ownerId).verifySession(
        parsed?.sessionId ?? "",
        parsed?.secret ?? "",
      ),
    ).toBe(true);
  });

  test("clears the adoption pause in development builds only", async () => {
    const clearsPause = [
      "development-adoption-paused=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    ];
    const signIn = () =>
      completeSignIn(developmentIdentity(), testContext(), {
        request,
        returnPath: null,
      });
    expect(await signIn()).toMatchObject({ extraSetCookies: clearsPause });
    vi.stubEnv("DEV", false);
    try {
      expect(await signIn()).toMatchObject({ extraSetCookies: [] });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("keeps a safe return path and drops a foreign one", async () => {
    const options = (returnPath: string | null) => ({ request, returnPath });
    const identity = developmentIdentity();
    const safe = await completeSignIn(
      identity,
      testContext(),
      options("/inbox/done"),
    );
    const foreign = await completeSignIn(
      identity,
      testContext(),
      options("https://evil.example/"),
    );
    const protocolRelative = await completeSignIn(
      identity,
      testContext(),
      options("//evil.example/"),
    );
    expect(safe).toMatchObject({ redirectTo: "/inbox/done" });
    expect(foreign).toMatchObject({ redirectTo: "/inbox" });
    expect(protocolRelative).toMatchObject({ redirectTo: "/inbox" });
  });

  test("an unknown credential makes no session", async () => {
    const identity = unknownIdentity();
    const result = await completeSignIn(identity, testContext(), {
      request,
      returnPath: null,
    });
    expect(result).toEqual({ error: "unknown_credential" });
  });
});
