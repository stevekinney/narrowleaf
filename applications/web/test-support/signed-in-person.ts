import { env as environment } from "cloudflare:workers";
import { RouterContextProvider } from "react-router";
import type { VerifiedIdentity } from "../application/library/authentication/provider.ts";
import { completeSignIn } from "../application/library/authentication/sign-in.ts";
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

/** Signs a new person in and returns their id and a `Cookie` header value for `http://example.com/`. */
export async function createSignedInPerson(
  options: { displayName?: string } = {},
): Promise<{ ownerId: string; cookie: string }> {
  const result = await completeSignIn(
    developmentIdentity(options.displayName),
    testContext(),
    { request: new Request("http://example.com/"), returnPath: null },
  );
  if ("error" in result) throw new Error(result.error);
  const cookie = result.setCookie.split(";")[0];
  if (cookie === undefined) throw new Error("no cookie");
  return { ownerId: result.ownerId, cookie };
}
