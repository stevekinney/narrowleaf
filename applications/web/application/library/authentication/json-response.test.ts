import { describe, expect, it } from "vitest";
import { testContext } from "../../../test-support/signed-in-person.ts";
import { jsonError, jsonFieldErrors } from "./json-response.ts";
import { signInRateLimited } from "./rate-limit.ts";
import { relyingPartyFor } from "./relying-party.ts";

describe("jsonError", () => {
  it("is a 400 with the code and the request id", async () => {
    const response = jsonError(testContext(), "attempt_expired");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "attempt_expired",
      requestId: "test",
    });
  });

  it("is a 429 with Retry-After for rate_limited, a minute by default", async () => {
    const response = jsonError(testContext(), "rate_limited");
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toEqual({
      error: "rate_limited",
      requestId: "test",
      retryAfterSeconds: 60,
    });
  });

  it("honours a given wait", () => {
    const response = jsonError(testContext(), "rate_limited", {
      retryAfterSeconds: 5,
    });
    expect(response.headers.get("Retry-After")).toBe("5");
  });
});

describe("jsonFieldErrors", () => {
  it("is a 422 with the errors and the values", async () => {
    const response = jsonFieldErrors(
      { displayName: "No." },
      { displayName: "" },
    );
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      fieldErrors: { displayName: "No." },
      values: { displayName: "" },
    });
  });
});

describe("signInRateLimited", () => {
  function limiterSeeing(keys: string[], success: boolean) {
    return {
      SIGN_IN_RATE_LIMITER: {
        limit({ key }: { key: string }) {
          keys.push(key);
          return Promise.resolve({ success });
        },
      },
    };
  }

  it("keys on the client address, or the local address", async () => {
    const keys: string[] = [];
    const environment = limiterSeeing(keys, true);
    const headers = { "cf-connecting-ip": "203.0.113.9" };
    await signInRateLimited(
      new Request("http://example.com/", { headers }),
      environment,
    );
    await signInRateLimited(new Request("http://example.com/"), environment);
    expect(keys).toEqual(["203.0.113.9", "127.0.0.1"]);
  });

  it("is true when the limiter refuses", async () => {
    const request = new Request("http://example.com/");
    expect(await signInRateLimited(request, limiterSeeing([], false))).toBe(
      true,
    );
    expect(await signInRateLimited(request, limiterSeeing([], true))).toBe(
      false,
    );
  });
});

describe("relyingPartyFor", () => {
  it("is the request's host and origin", () => {
    expect(
      relyingPartyFor("https://narrowleaf.example.workers.dev/a?b=1"),
    ).toEqual({
      id: "narrowleaf.example.workers.dev",
      origin: "https://narrowleaf.example.workers.dev",
    });
    expect(relyingPartyFor("http://localhost:5683/")).toEqual({
      id: "localhost",
      origin: "http://localhost:5683",
    });
  });
});
