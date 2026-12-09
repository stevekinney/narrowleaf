import { describe, expect, it } from "vitest";
import {
  attemptCookieName,
  parseAttemptCookie,
  serializeAttemptCookie,
} from "./attempt-cookie.ts";

const local = "http://localhost:5683/";
const deployed = "https://narrowleaf.example.workers.dev/";
const id = "6f1d3a52-0c1e-4c3a-9a44-2f6f2b3d9a10";

function requestWith(url: string, cookie: string): Request {
  return new Request(url, { headers: { Cookie: cookie } });
}

describe("attemptCookieName", () => {
  it("drops the __Host- prefix on localhost only", () => {
    expect(attemptCookieName(local)).toBe("sign-in-attempt");
    expect(attemptCookieName(deployed)).toBe("__Host-sign-in-attempt");
  });
});

describe("serializeAttemptCookie", () => {
  it("is Secure with the __Host- form", () => {
    expect(serializeAttemptCookie(id, deployed)).toBe(
      `__Host-sign-in-attempt=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600; Secure`,
    );
  });

  it("has no Secure on localhost", () => {
    const cookie = serializeAttemptCookie(id, local);
    expect(cookie).toBe(
      `sign-in-attempt=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
    );
    expect(cookie).not.toContain("Secure");
  });
});

describe("parseAttemptCookie", () => {
  it("finds the id among other cookies", () => {
    const cookie = `a=1; sign-in-attempt=${id}; b=2`;
    expect(parseAttemptCookie(requestWith(local, cookie))).toBe(id);
  });

  it("returns null for no cookie and for a value that isn't a UUID", () => {
    expect(parseAttemptCookie(new Request(local))).toBeNull();
    const request = requestWith(local, "sign-in-attempt=not-a-uuid");
    expect(parseAttemptCookie(request)).toBeNull();
  });

  it("returns null for the other environment's cookie name", () => {
    expect(
      parseAttemptCookie(requestWith(deployed, `sign-in-attempt=${id}`)),
    ).toBeNull();
    expect(
      parseAttemptCookie(requestWith(local, `__Host-sign-in-attempt=${id}`)),
    ).toBeNull();
  });
});
