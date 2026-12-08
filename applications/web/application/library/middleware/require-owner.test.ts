import { env as environment } from "cloudflare:workers";
import { RouterContextProvider } from "react-router";
import { describe, expect, test } from "vitest";
import {
  ownerIdContext,
  ownerStoreContext,
  sessionEndedContext,
} from "../context.ts";
import { ownerOrNull, requireOwner } from "./session.ts";

function signedOut(ended = false): RouterContextProvider {
  const context = new RouterContextProvider();
  context.set(sessionEndedContext, ended);
  return context;
}

function thrown(context: RouterContextProvider, request: Request): Response {
  try {
    requireOwner(context, request);
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
  throw new Error("requireOwner did not throw");
}

function location(
  request: Request,
  context: RouterContextProvider = signedOut(),
): string | null {
  const response = thrown(context, request);
  expect(response.status).toBe(302);
  return response.headers.get("Location");
}

const base = "http://example.com";

describe("signed out", () => {
  test("a GET returns to its own path and query", () => {
    expect(location(new Request(`${base}/stub?x=1`))).toBe(
      "/sign-in?return=%2Fstub%3Fx%3D1",
    );
  });

  test("an ended session adds the notice", () => {
    expect(location(new Request(`${base}/stub?x=1`), signedOut(true))).toBe(
      "/sign-in?return=%2Fstub%3Fx%3D1&notice=session-ended",
    );
  });

  test("a HEAD behaves like a GET", () => {
    expect(location(new Request(`${base}/stub`, { method: "HEAD" }))).toBe(
      "/sign-in?return=%2Fstub",
    );
  });

  test.each([
    ["/stub.data?x=1", "/sign-in?return=%2Fstub%3Fx%3D1"],
    ["/_.data", "/sign-in?return=%2F"],
    ["/stub.data?x=1&_routes=a", "/sign-in?return=%2Fstub%3Fx%3D1"],
    ["/stub/_.data", "/sign-in?return=%2Fstub%2F"],
  ])("a data request for %s returns to the document path", (path, expected) => {
    expect(location(new Request(`${base}${path}`))).toBe(expected);
  });

  test("a POST returns to a same-origin Referer", () => {
    const request = new Request(`${base}/stub`, {
      method: "POST",
      headers: { Referer: `${base}/stub?x=1` },
    });
    expect(location(request)).toBe("/sign-in?return=%2Fstub%3Fx%3D1");
  });

  test("a POST with a foreign Referer or none has no return", () => {
    const foreign = new Request(`${base}/stub`, {
      method: "POST",
      headers: { Referer: "https://evil.example/stub" },
    });
    expect(location(foreign)).toBe("/sign-in");
    expect(location(new Request(`${base}/stub`, { method: "POST" }))).toBe(
      "/sign-in",
    );
    const broken = new Request(`${base}/stub`, {
      method: "POST",
      headers: { Referer: "not a url" },
    });
    expect(location(broken, signedOut(true))).toBe(
      "/sign-in?notice=session-ended",
    );
  });

  test("ownerOrNull is null", () => {
    expect(ownerOrNull(signedOut())).toBeNull();
  });
});

describe("signed in", () => {
  test("requireOwner and ownerOrNull return the same pair", () => {
    const context = new RouterContextProvider();
    const ownerStore = environment.OWNER_STORE.getByName(crypto.randomUUID());
    const ownerId = crypto.randomUUID();
    context.set(ownerIdContext, ownerId);
    context.set(ownerStoreContext, ownerStore);
    const request = new Request(`${base}/stub`);
    expect(requireOwner(context, request)).toEqual({ ownerId, ownerStore });
    expect(ownerOrNull(context)).toEqual({ ownerId, ownerStore });
  });
});
