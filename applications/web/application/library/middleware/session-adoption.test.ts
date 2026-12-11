import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { RouterContextProvider } from "react-router";
import { describe, expect, test } from "vitest";
import { action as signOutAction } from "../../routes/sign-out.tsx";
import { completeSignIn } from "../authentication/sign-in.ts";
import {
  cloudflareContext,
  ownerIdContext,
  requestIdContext,
  sessionEndedContext,
  sessionIdContext,
} from "../context.ts";
import { sessionMiddleware } from "./session.ts";

// The isolation coverage for the development user: adoption never overrides a cookie, and a bad
// cookie never lets someone else's session through. On http://localhost/ the cookie is `session`.

const freshName = (label: string) => `dev-${label}-${crypto.randomUUID()}`;
const wrongSecret = "A".repeat(43);

function localhostContext(developmentUser: string) {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, {
    // The generated `Env` has no such key when `.dev.vars` is absent.
    environment: Object.assign({}, environment, {
      NARROWLEAF_DEV_USER: developmentUser,
    }),
    executionContext: {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext,
  });
  context.set(requestIdContext, "test");
  return context;
}

async function signInOnLocalhost(displayName: string) {
  const result = await completeSignIn(
    {
      provider: "development",
      subject: displayName,
      displayName,
      timeZone: "UTC",
      newUser: { userId: crypto.randomUUID() },
    },
    localhostContext(displayName),
    { request: new Request("http://localhost/"), returnPath: null },
  );
  if ("error" in result) throw new Error(result.error);
  const cookie = result.setCookie.split(";")[0] ?? "";
  const [userId = "", sessionId = "", secret = ""] = cookie
    .slice(cookie.indexOf("=") + 1)
    .split(".");
  return { ownerId: result.ownerId, cookie, userId, sessionId, secret };
}

async function run(
  request: Request,
  context: RouterContextProvider,
): Promise<Response> {
  const result = await sessionMiddleware(
    {
      request,
      url: new URL(request.url),
      pattern: "/",
      params: {},
      context,
    },
    () => Promise.resolve(new Response(null)),
  );
  if (!(result instanceof Response)) throw new Error("expected a Response");
  return result;
}

function cookieHeader(userId: string, sessionId: string, secret: string) {
  return { Cookie: `session=${userId}.${sessionId}.${secret}` };
}

function openSessions(ownerId: string): Promise<number> {
  return runInDurableObject(
    environment.OWNER_STORE.getByName(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(
          "SELECT COUNT(*) AS total FROM sessions WHERE revoked_at IS NULL",
        )
        .one().total,
  );
}

async function people() {
  const alexName = freshName("alex");
  const alex = await signInOnLocalhost(alexName);
  return { alexName, alex };
}

describe("adoption and cookies", () => {
  test("a valid cookie wins over adoption", async () => {
    const { alexName, alex } = await people();
    const sam = await signInOnLocalhost(freshName("sam"));
    const context = localhostContext(alexName);
    await run(
      new Request("http://localhost/", {
        headers: { Cookie: sam.cookie },
      }),
      context,
    );
    expect(context.get(ownerIdContext)).toBe(sam.ownerId);
    expect(context.get(ownerIdContext)).not.toBe(alex.ownerId);
  });

  test("a verified session exposes its id, and the adopted development user has none", async () => {
    const { alexName, alex } = await people();
    const withCookie = localhostContext(alexName);
    await run(
      new Request("http://localhost/", { headers: { Cookie: alex.cookie } }),
      withCookie,
    );
    expect(withCookie.get(sessionIdContext)).toBe(alex.sessionId);

    const adopted = localhostContext(alexName);
    await run(new Request("http://localhost/"), adopted);
    expect(adopted.get(ownerIdContext)).toBe(alex.ownerId);
    expect(adopted.get(sessionIdContext)).toBeNull();
  });

  test("the wrong secret ends the session and then adopts the development user", async () => {
    const { alexName, alex } = await people();
    const sam = await signInOnLocalhost(freshName("sam"));
    const context = localhostContext(alexName);
    const response = await run(
      new Request("http://localhost/", {
        headers: cookieHeader(sam.userId, sam.sessionId, wrongSecret),
      }),
      context,
    );
    expect(context.get(ownerIdContext)).toBe(alex.ownerId);
    expect(context.get(sessionEndedContext)).toBe(true);
    expect(response.headers.getSetCookie()).toEqual([
      "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    ]);
  });

  test("a cookie mixing two people's ids is ended the same way", async () => {
    const { alexName, alex } = await people();
    const personA = await signInOnLocalhost(freshName("a"));
    const personB = await signInOnLocalhost(freshName("b"));
    const context = localhostContext(alexName);
    const response = await run(
      new Request("http://localhost/", {
        headers: cookieHeader(
          personA.userId,
          personB.sessionId,
          personB.secret,
        ),
      }),
      context,
    );
    expect(context.get(ownerIdContext)).toBe(alex.ownerId);
    expect(context.get(sessionEndedContext)).toBe(true);
    expect(response.headers.getSetCookie()).toEqual([
      "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    ]);
  });

  test("no cookie off localhost is nobody", async () => {
    const { alexName } = await people();
    const context = localhostContext(alexName);
    await run(new Request("http://example.com/"), context);
    expect(context.get(ownerIdContext)).toBeNull();
    expect(context.get(sessionEndedContext)).toBe(false);
  });

  test("signing out while adopted skips the revoke and pauses adoption", async () => {
    const { alexName, alex } = await people();
    const context = localhostContext(alexName);
    const request = new Request("http://localhost/sign-out", {
      method: "POST",
      headers: { Origin: "http://localhost" },
    });
    await run(request, context);
    expect(context.get(ownerIdContext)).toBe(alex.ownerId);
    expect(await openSessions(alex.ownerId)).toBe(1);

    const response = await signOutAction({
      request,
      params: {},
      context,
    } as unknown as Parameters<typeof signOutAction>[0]);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/sign-in?notice=signed-out");
    expect(
      response.headers
        .getSetCookie()
        .some((entry) => entry.startsWith("development-adoption-paused=1")),
    ).toBe(true);
    expect(await openSessions(alex.ownerId)).toBe(1);

    const afterwards = localhostContext(alexName);
    await run(
      new Request("http://localhost/", {
        headers: { Cookie: "development-adoption-paused=1" },
      }),
      afterwards,
    );
    expect(afterwards.get(ownerIdContext)).toBeNull();
    expect(afterwards.get(sessionEndedContext)).toBe(false);
  });
});
