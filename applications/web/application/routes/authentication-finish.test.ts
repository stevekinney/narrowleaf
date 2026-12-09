import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { graphemeLength } from "@narrowleaf/domain/normalize-title";
import { describe, expect, test } from "vitest";
import { parseSessionCookie } from "../library/session-cookie.ts";

const origin = "http://example.com";

function freshName(): string {
  return `dev-${crypto.randomUUID()}`;
}

function post(
  path: string,
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
) {
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: origin, ...headers },
    body: new URLSearchParams(fields),
  });
}

const finish = (fields: Record<string, string>, query = "") =>
  post(`/auth/development/finish${query}`, fields);

function userIdIn(response: Response): string {
  const cookie = response.headers.getSetCookie()[0] ?? "";
  const value = cookie.split(";")[0] ?? "";
  const parsed = parseSessionCookie(
    new Request(origin, { headers: { Cookie: value } }),
  );
  return parsed?.userId ?? "";
}

function profileOf(userId: string) {
  return runInDurableObject(
    environment.OWNER_STORE.getByName(userId),
    (instance) => instance.getProfile(),
  );
}

describe("a successful development sign-in", () => {
  test("is a 303 to the Inbox with the session cookie", async () => {
    const response = await finish({ name: freshName() });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/inbox");
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-session=/);
  });

  test("keeps a safe return path and drops a foreign one", async () => {
    const foreign = await finish({ name: freshName() }, "?return=//evil.com");
    expect(foreign.headers.get("Location")).toBe("/inbox");
    const safe = await finish({ name: freshName() }, "?return=/inbox/done");
    expect(safe.headers.get("Location")).toBe("/inbox/done");
  });

  test("answers JSON when asked", async () => {
    const response = await post(
      "/auth/development/finish",
      { name: freshName() },
      { Accept: "application/json" },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ redirectTo: "/inbox" });
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-session=/);
  });

  test("stores a valid time zone and falls back to UTC", async () => {
    const bad = await finish({ name: freshName(), timeZone: "Not/AZone" });
    expect((await profileOf(userIdIn(bad)))?.timeZone).toBe("UTC");
    const paris = await finish({ name: freshName(), timeZone: "Europe/Paris" });
    expect((await profileOf(userIdIn(paris)))?.timeZone).toBe("Europe/Paris");
    const missing = await finish({ name: freshName() });
    expect((await profileOf(userIdIn(missing)))?.timeZone).toBe("UTC");
  });

  test("the same name is the same person, and names are case-sensitive", async () => {
    const name = freshName();
    const first = await finish({ name, timeZone: "Europe/Paris" });
    const second = await finish({ name, timeZone: "Asia/Tokyo" });
    expect(userIdIn(second)).toBe(userIdIn(first));
    expect((await profileOf(userIdIn(second)))?.timeZone).toBe("Europe/Paris");
    const shouting = await finish({ name: name.toUpperCase() });
    expect(userIdIn(shouting)).not.toBe(userIdIn(first));
  });

  test("clears the adoption pause", async () => {
    const response = await finish({ name: freshName() });
    expect(response.headers.getSetCookie()[1]).toBe(
      "development-adoption-paused=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    );
  });

  test("is never rate limited", async () => {
    const name = freshName();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      expect((await finish({ name })).status).toBe(303);
    }
  });
});

describe("a rejected name", () => {
  const form = "/sign-in/development";

  test("empty is a 303 back to the form with no cookie", async () => {
    const response = await finish({ name: "" });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(`${form}?error=empty`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  test("whitespace only is empty and keeps no name", async () => {
    const response = await finish({ name: "   " });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(`${form}?error=empty`);
  });

  test("a name that is too long comes back, with the return path last", async () => {
    const long = "a".repeat(81);
    const plain = await finish({ name: long });
    expect(plain.status).toBe(303);
    expect(plain.headers.get("Location")).toBe(
      `${form}?error=too-long&name=${long}`,
    );
    const withReturn = await finish({ name: long }, "?return=/inbox/done");
    expect(withReturn.status).toBe(303);
    expect(withReturn.headers.get("Location")).toBe(
      `${form}?error=too-long&name=${long}&return=%2Finbox%2Fdone`,
    );
  });

  test("the typed value is trimmed and its spaces are plus signs", async () => {
    const typed = `${"a ".repeat(40)}b`;
    const response = await finish({ name: `  ${typed}  ` });
    const location = response.headers.get("Location") ?? "";
    expect(location).toContain("+");
    expect(location).not.toContain("%20");
    const url = new URL(location, origin);
    expect(url.searchParams.get("name")).toBe(typed);
  });

  test("a long name is cut to 200 characters", async () => {
    const response = await finish({ name: "x".repeat(300) });
    const url = new URL(response.headers.get("Location") ?? "", origin);
    expect(url.searchParams.get("name")).toBe("x".repeat(200));
  });

  test("the cut never splits a grapheme", async () => {
    const family = "👨‍👩‍👧";
    const response = await finish({
      name: `${"a".repeat(199)}${family}${"b".repeat(200)}`,
    });
    const url = new URL(response.headers.get("Location") ?? "", origin);
    const kept = url.searchParams.get("name") ?? "";
    expect(graphemeLength(kept)).toBe(200);
    expect(kept.endsWith(family)).toBe(true);
    expect(kept.isWellFormed()).toBe(true);
  });
});

describe("the route", () => {
  test("unknown providers and the unregistered passkey provider are 404", async () => {
    expect((await post("/auth/passkey/finish")).status).toBe(404);
    expect((await post("/auth/unknown/finish")).status).toBe(404);
  });

  test("a foreign Origin is a 403", async () => {
    const response = await post(
      "/auth/development/finish",
      { name: freshName() },
      { Origin: "https://evil.example" },
    );
    expect(response.status).toBe(403);
  });

  test("GET is 405 and allows POST", async () => {
    const response = await exports.default.fetch(
      `${origin}/auth/development/finish`,
      { redirect: "manual" },
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });
});

describe("start", () => {
  test("goes to the form, carrying the return path", async () => {
    const plain = await post("/auth/development/start");
    expect(plain.status).toBe(303);
    expect(plain.headers.get("Location")).toBe("/sign-in/development");
    const returning = await post("/auth/development/start?return=/inbox/done");
    expect(returning.headers.get("Location")).toBe(
      "/sign-in/development?return=%2Finbox%2Fdone",
    );
  });
});
