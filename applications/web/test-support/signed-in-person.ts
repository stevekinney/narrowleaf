import { env as environment } from "cloudflare:workers";
import { RouterContextProvider } from "react-router";
import type { VerifiedIdentity } from "../application/library/authentication/provider.ts";
import {
  completeSignIn,
  directoryStub,
  userForId,
} from "../application/library/authentication/sign-in.ts";
import { serializeSessionCookie } from "../application/library/session-cookie.ts";
import {
  cloudflareContext,
  requestIdContext,
} from "../application/library/context.ts";

export function testContext(
  testEnvironment: Cloudflare.Env = environment,
): RouterContextProvider {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, {
    environment: testEnvironment,
    executionContext: {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext,
  });
  context.set(requestIdContext, "test");
  return context;
}

export function developmentIdentity(
  displayName = "Test Person",
): VerifiedIdentity & { newUser: { userId: string } } {
  return {
    provider: "development",
    subject: crypto.randomUUID(),
    displayName,
    timeZone: "UTC",
    newUser: { userId: crypto.randomUUID() },
  };
}

function randomHexadecimal(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Adds `count` passkeys the way Profile does: in the person's store, then linked in the Directory. */
async function addSeededPasskeys(
  ownerId: string,
  count: number,
): Promise<string[]> {
  const store = userForId(environment, ownerId);
  const directory = directoryStub(environment);
  const credentialIds: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    const credentialId = `seeded-${String(index)}-${randomHexadecimal()}`;
    await store.addPasskey({
      credentialId,
      publicKey: new Uint8Array([1, 2, 3]),
      counter: 0,
      transports: [],
      aaguid: "00000000-0000-0000-0000-000000000000",
      name: "Passkey",
      lastUsedAt: null,
    });
    await directory.linkIdentity("passkey", credentialId, ownerId);
    credentialIds.push(credentialId);
  }
  return credentialIds;
}

/**
 * Signs a new person in and returns their id and a `Cookie` header value for `http://example.com/`,
 * or for `origin` (the MCP tests use `https://example.com`, whose cookie has a different name).
 * `passkeys` adds that many passkeys, oldest first, and `passkeyIds` lists their credential ids.
 */
export async function createSignedInPerson(
  options: { displayName?: string; passkeys?: number; origin?: string } = {},
): Promise<{
  ownerId: string;
  cookie: string;
  sessionId: string;
  passkeyIds: string[];
}> {
  const result = await completeSignIn(
    developmentIdentity(options.displayName),
    testContext(),
    {
      request: new Request(`${options.origin ?? "http://example.com"}/`),
      returnPath: null,
    },
  );
  if ("error" in result) throw new Error(result.error);
  const cookie = result.setCookie.split(";")[0];
  if (cookie === undefined) throw new Error("no cookie");
  const passkeyIds = await addSeededPasskeys(
    result.ownerId,
    options.passkeys ?? 0,
  );
  return {
    ownerId: result.ownerId,
    cookie,
    sessionId: sessionIdOf(cookie),
    passkeyIds,
  };
}

/** The session id in a `name=userId.sessionId.secret` cookie. */
function sessionIdOf(cookie: string): string {
  const value = cookie.slice(cookie.indexOf("=") + 1);
  return value.split(".")[1] ?? "";
}

/** A second, separate session for a person who already has one: its `Cookie` header value and id. */
export async function addSession(
  ownerId: string,
  origin: string,
): Promise<{ cookie: string; sessionId: string }> {
  const session = await userForId(environment, ownerId).createSession();
  const cookie = serializeSessionCookie(
    { userId: ownerId, ...session },
    `${origin}/`,
  ).split(";")[0];
  if (cookie === undefined) throw new Error("no cookie");
  return { cookie, sessionId: sessionIdOf(cookie) };
}
