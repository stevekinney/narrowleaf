import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import type { RouterContextProvider } from "react-router";
import { describe, expect, test } from "vitest";
import {
  createSignedInPerson,
  testContext,
} from "../../../test-support/signed-in-person.ts";
import { ownerIdContext, sessionEndedContext } from "../context.ts";
import { sessionMiddleware } from "./session.ts";

const clearing =
  "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure";

function fetchPath(path: string, cookie?: string) {
  return exports.default.fetch(`http://example.com${path}`, {
    redirect: "manual",
    headers: {
      Origin: "http://example.com",
      ...(cookie === undefined ? {} : { Cookie: cookie }),
    },
  });
}

/** `[userId, sessionId, secret]` from a `__Host-session=...` cookie header value. */
function partsOf(cookie: string): [string, string, string] {
  const [userId = "", sessionId = "", secret = ""] = cookie
    .slice(cookie.indexOf("=") + 1)
    .split(".");
  return [userId, sessionId, secret];
}

function cookieFor(userId: string, sessionId: string, secret: string) {
  return `__Host-session=${userId}.${sessionId}.${secret}`;
}

const otherSecret = "B".repeat(43);

describe("through the Worker", () => {
  test("a valid cookie sends / to the Inbox", async () => {
    const { cookie } = await createSignedInPerson();
    const response = await fetchPath("/", cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/inbox");
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  test("no cookie sends / to sign in and sets no cookie", async () => {
    const response = await fetchPath("/");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/sign-in");
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  async function expectEnded(cookie: string) {
    const response = await fetchPath("/", cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/sign-in?notice=session-ended",
    );
    expect(response.headers.getSetCookie()).toEqual([clearing]);
  }

  test("the wrong secret ends the session", async () => {
    const { cookie } = await createSignedInPerson();
    const [userId, sessionId] = partsOf(cookie);
    await expectEnded(cookieFor(userId, sessionId, otherSecret));
  });

  test("a revoked session ends", async () => {
    const { ownerId, cookie } = await createSignedInPerson();
    const [, sessionId] = partsOf(cookie);
    await environment.OWNER_STORE.getByName(ownerId).revokeSession(sessionId);
    await expectEnded(cookie);
  });

  test("an expired session ends", async () => {
    const { ownerId, cookie } = await createSignedInPerson();
    const [, sessionId] = partsOf(cookie);
    await runInDurableObject(
      environment.OWNER_STORE.getByName(ownerId),
      (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE sessions SET expires_at = ? WHERE id = ?",
          Date.now() - 1,
          sessionId,
        );
      },
    );
    await expectEnded(cookie);
  });

  test("a malformed cookie ends the session", async () => {
    await expectEnded("__Host-session=nonsense");
  });

  test("isolation: person B's id with person A's session does not sign in", async () => {
    const personA = await createSignedInPerson();
    const personB = await createSignedInPerson();
    const [, sessionId, secret] = partsOf(personA.cookie);
    await expectEnded(cookieFor(personB.ownerId, sessionId, secret));
  });

  test("a forged user id is signed out", async () => {
    const { cookie } = await createSignedInPerson();
    const [, sessionId, secret] = partsOf(cookie);
    await expectEnded(cookieFor(crypto.randomUUID(), sessionId, secret));
  });

  test("a redirect and an error response both carry the clearing cookie", async () => {
    const bad = cookieFor(
      crypto.randomUUID(),
      crypto.randomUUID(),
      otherSecret,
    );
    for (const path of ["/no-such-page", "/no-such-page.data"]) {
      const response = await fetchPath(path, bad);
      expect(response.status).toBe(404);
      expect(response.headers.getSetCookie()).toEqual([clearing]);
    }
  });
});

describe("a data request that needs sign-in", () => {
  test("is a 202 turbo-stream redirect to sign in", async () => {
    const response = await fetchPath("/_.data");
    expect(response.status).toBe(202);
    expect(response.headers.get("Location")).toBeNull();
    expect(response.headers.get("Content-Type")).toBe("text/x-script");
    const body = await response.text();
    expect(body).toContain("/sign-in");
    expect(body).not.toContain("notice=session-ended");
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  test("says the session ended and clears the cookie when the cookie is bad", async () => {
    const bad = cookieFor(
      crypto.randomUUID(),
      crypto.randomUUID(),
      otherSecret,
    );
    const response = await fetchPath("/_.data", bad);
    expect(response.status).toBe(202);
    expect(response.headers.get("Location")).toBeNull();
    expect(await response.text()).toContain("notice=session-ended");
    expect(response.headers.getSetCookie()).toEqual([clearing]);
  });
});

function middlewareArguments(
  request: Request,
  context: RouterContextProvider = testContext(),
) {
  return {
    context,
    arguments_: {
      request,
      url: new URL(request.url),
      pattern: "/",
      params: {},
      context,
    },
  };
}

function expectResponse(result: unknown): Response {
  if (!(result instanceof Response)) throw new Error("expected a Response");
  return result;
}

describe("called directly", () => {
  test.each([
    [
      "a redirect",
      () => new Response(null, { status: 302, headers: { Location: "/x" } }),
    ],
    ["a 404", () => new Response("missing", { status: 404 })],
  ])("appends the clearing cookie to %s", async (_label, make) => {
    const request = new Request("http://example.com/x", {
      headers: { Cookie: "__Host-session=bad" },
    });
    const { arguments_ } = middlewareArguments(request);
    const result = await sessionMiddleware(arguments_, () =>
      Promise.resolve(make()),
    );
    expect(expectResponse(result).headers.getSetCookie()).toEqual([clearing]);
  });

  test("does not clear twice when the response sets the cookie itself", async () => {
    const request = new Request("http://example.com/x", {
      headers: { Cookie: "__Host-session=bad" },
    });
    const { arguments_ } = middlewareArguments(request);
    const result = await sessionMiddleware(arguments_, () => {
      const response = new Response(null, { status: 303 });
      response.headers.append("Set-Cookie", clearing);
      return Promise.resolve(response);
    });
    expect(expectResponse(result).headers.getSetCookie()).toEqual([clearing]);
  });

  test("leaves a response alone when there is no cookie", async () => {
    const request = new Request("http://example.com/x");
    const { arguments_, context } = middlewareArguments(request);
    const result = await sessionMiddleware(arguments_, () =>
      Promise.resolve(new Response("ok")),
    );
    expect(expectResponse(result).headers.get("Set-Cookie")).toBeNull();
    expect(context.get(sessionEndedContext)).toBe(false);
  });

  test("a forged user id never reaches an OwnerStore", async () => {
    const person = await createSignedInPerson();
    const trap = {
      ...environment,
      OWNER_STORE: {
        getByName() {
          throw new Error("forged id reached OwnerStore");
        },
      },
    } as unknown as Cloudflare.Env;

    // The spread keeps the bindings: a real user id does reach the OwnerStore.
    const [, sessionId, secret] = partsOf(person.cookie);
    const real = new Request("http://example.com/x", {
      headers: { Cookie: person.cookie },
    });
    const realContext = testContext(trap);
    await expect(
      sessionMiddleware(middlewareArguments(real, realContext).arguments_, () =>
        Promise.resolve(new Response("ok")),
      ),
    ).rejects.toThrow("forged id reached OwnerStore");

    const forged = new Request("http://example.com/x", {
      headers: {
        Cookie: cookieFor(crypto.randomUUID(), sessionId, secret),
      },
    });
    const forgedContext = testContext(trap);
    const result = await sessionMiddleware(
      middlewareArguments(forged, forgedContext).arguments_,
      () => Promise.resolve(new Response("ok")),
    );
    expect(expectResponse(result).status).toBe(200);
    expect(forgedContext.get(ownerIdContext)).toBeNull();
    expect(forgedContext.get(sessionEndedContext)).toBe(true);
  });
});
