import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

const clearing =
  "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure";
const sessionCookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith("__Host-session="));

function signOut(cookie?: string, origin = "http://example.com") {
  return exports.default.fetch("http://example.com/sign-out", {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: origin,
      ...(cookie === undefined ? {} : { Cookie: cookie }),
    },
  });
}

function expectSignedOutResponse(response: Response) {
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/sign-in?notice=signed-out");
  expect(sessionCookies(response)).toEqual([clearing]);
}

test("signing out revokes the session and clears the cookie", async () => {
  const { ownerId, cookie } = await createSignedInPerson();
  const [, sessionId = "", secret = ""] = cookie
    .slice(cookie.indexOf("=") + 1)
    .split(".");
  expectSignedOutResponse(await signOut(cookie));

  const store = environment.OWNER_STORE.getByName(ownerId);
  const verified = await runInDurableObject(store, (instance) =>
    instance.verifySession(sessionId, secret),
  );
  expect(verified).toBe(false);

  const home = await exports.default.fetch("http://example.com/", {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
  expect(home.headers.get("Location")).toBe("/sign-in?notice=session-ended");
});

test("signing out twice is the same 303", async () => {
  const { cookie } = await createSignedInPerson();
  expectSignedOutResponse(await signOut(cookie));
  expectSignedOutResponse(await signOut(cookie));
});

test("signing out with no cookie is the same 303", async () => {
  expectSignedOutResponse(await signOut());
});

test("a malformed session cookie gets exactly one clearing Set-Cookie", async () => {
  const response = await signOut("__Host-session=nonsense");
  expectSignedOutResponse(response);
  // The session cookie's clearing, plus the development pause cookie.
  expect(response.headers.getSetCookie()).toHaveLength(2);
});

test("signing out pauses development adoption with a session cookie", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await signOut(cookie);
  const paused = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("development-adoption-paused=1"));
  expect(paused).toBe(
    "development-adoption-paused=1; HttpOnly; SameSite=Lax; Path=/",
  );
  expect(paused).not.toMatch(/Max-Age|Expires|Secure/);
});

test("GET is 405 and allows POST", async () => {
  const response = await exports.default.fetch("http://example.com/sign-out", {
    redirect: "manual",
  });
  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("POST");
});

test("a foreign Origin is a 403", async () => {
  const { cookie } = await createSignedInPerson();
  const response = await signOut(cookie, "https://evil.example");
  expect(response.status).toBe(403);
  expect(response.headers.get("Set-Cookie")).toBeNull();
});
