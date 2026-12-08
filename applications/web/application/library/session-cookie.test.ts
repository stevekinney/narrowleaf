import { afterEach, describe, expect, test, vi } from "vitest";
import {
  clearSessionCookie,
  hasSessionCookie,
  hostCookieName,
  parseSessionCookie,
  serializeSessionCookie,
  sessionCookieName,
  uuidPattern,
} from "./session-cookie.ts";

const secret = "A".repeat(43);
const userId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const value = `${userId}.${sessionId}.${secret}`;

function requestWith(cookie: string, url = "https://example.workers.dev/") {
  return new Request(url, { headers: { Cookie: cookie } });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("cookie names", () => {
  test("the local name is plain and every other is __Host-", () => {
    expect(sessionCookieName("http://localhost:5683/")).toBe("session");
    expect(sessionCookieName("http://127.0.0.1:5683/")).toBe("session");
    expect(sessionCookieName("https://narrowleaf.example.workers.dev/")).toBe(
      "__Host-session",
    );
    expect(sessionCookieName("http://example.com/")).toBe("__Host-session");
    expect(sessionCookieName("https://localhost/")).toBe("__Host-session");
    expect(hostCookieName("attempt", "http://localhost/")).toBe("attempt");
    expect(hostCookieName("attempt", "https://example.com/")).toBe(
      "__Host-attempt",
    );
  });
});

describe("serializing", () => {
  const options = { userId, sessionId, secret, expiresAt: 0 };

  test("Secure is present only on the __Host- form", () => {
    expect(serializeSessionCookie(options, "https://example.com/")).toContain(
      "; Secure",
    );
    expect(
      serializeSessionCookie(options, "http://localhost:5683/"),
    ).not.toContain("Secure");
  });

  test("Max-Age is the seconds left, never below zero", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const thirtyDays = serializeSessionCookie(
      { ...options, expiresAt: Date.now() + 2_592_000_000 },
      "https://example.com/",
    );
    expect(thirtyDays).toBe(
      `__Host-session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000; Secure`,
    );
    const past = serializeSessionCookie(
      { ...options, expiresAt: 0 },
      "https://example.com/",
    );
    expect(past).toContain("Max-Age=0;");
    const partial = serializeSessionCookie(
      { ...options, expiresAt: Date.now() + 1500 },
      "https://example.com/",
    );
    expect(partial).toContain("Max-Age=2;");
  });

  test("clearing writes the attributes in order, Secure last", () => {
    expect(clearSessionCookie("https://example.com/")).toBe(
      "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    );
    expect(clearSessionCookie("http://localhost:5683/")).toBe(
      "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    );
  });
});

describe("parsing", () => {
  test("finds the cookie among others", () => {
    const request = requestWith(`other=1; __Host-session=${value}; third=2`);
    expect(parseSessionCookie(request)).toEqual({ userId, sessionId, secret });
    expect(hasSessionCookie(request)).toBe(true);
  });

  test.each([
    ["two parts", `${userId}.${secret}`],
    ["four parts", `${value}.x`],
    ["a non-UUID user id", `not-a-uuid.${sessionId}.${secret}`],
    [
      "an uppercase user id",
      `ABCDEF01-1111-4111-8111-111111111111.${sessionId}.${secret}`,
    ],
    ["a 42-character secret", `${userId}.${sessionId}.${secret.slice(1)}`],
    ["a secret containing =", `${userId}.${sessionId}.${secret.slice(1)}=`],
    ["nothing", ""],
  ])("rejects %s but still counts it as present", (_label, bad) => {
    const request = requestWith(`__Host-session=${bad}`);
    expect(parseSessionCookie(request)).toBeNull();
    expect(hasSessionCookie(request)).toBe(true);
  });

  test("ignores the other environment's name", () => {
    const request = requestWith(`session=${value}`);
    expect(parseSessionCookie(request)).toBeNull();
    expect(hasSessionCookie(request)).toBe(false);
    const local = requestWith(`__Host-session=${value}`, "http://localhost/");
    expect(parseSessionCookie(local)).toBeNull();
    expect(hasSessionCookie(local)).toBe(false);
  });

  test("a request with no Cookie header has no session cookie", () => {
    const request = new Request("https://example.com/");
    expect(parseSessionCookie(request)).toBeNull();
    expect(hasSessionCookie(request)).toBe(false);
  });
});

test("uuidPattern is lowercase and any version", () => {
  expect(uuidPattern.test(crypto.randomUUID())).toBe(true);
  expect(uuidPattern.test("00000000-0000-0000-0000-000000000000")).toBe(true);
  expect(uuidPattern.test(crypto.randomUUID().toUpperCase())).toBe(false);
});
