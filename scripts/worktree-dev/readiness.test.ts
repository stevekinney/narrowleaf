import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkoutIdentity } from "./checkout.ts";
import type { Route } from "./portless.ts";
import {
  anonymousVisitorCookie,
  findOwnedRoute,
  probeSignIn,
  signInTitle,
  type Fetcher,
} from "./readiness.ts";

const identity = checkoutIdentity({ branch: "topic" });
const own = identity.ports.dev;

function routeOn(port: number, pid: number): Route {
  return {
    hostname: "topic.narrowleaf.localhost",
    url: "https://topic.narrowleaf.localhost",
    port,
    pid,
    registeredAt: 1,
  };
}

const inCheckout = () => identity.path;

describe("findOwnedRoute", () => {
  it("finds nothing when no route points at the checkout's port", () => {
    expect(
      findOwnedRoute({
        identity,
        routes: [routeOn(own + 1, 10)],
        workingDirectoryOf: inCheckout,
      }),
    ).toEqual({ state: "none" });
  });

  it("owns a route whose process runs in the checkout", () => {
    const route = routeOn(own, 10);
    expect(
      findOwnedRoute({
        identity,
        routes: [route],
        workingDirectoryOf: inCheckout,
      }),
    ).toEqual({ state: "owned", route });
  });

  it("owns a route whose process runs in a folder inside the checkout", () => {
    const result = findOwnedRoute({
      identity,
      routes: [routeOn(own, 10)],
      workingDirectoryOf: () => `${identity.path}/applications/web`,
    });
    expect(result.state).toBe("owned");
  });

  it("refuses a route whose process runs in another checkout", () => {
    const result = findOwnedRoute({
      identity,
      routes: [routeOn(own, 10)],
      workingDirectoryOf: () => `${identity.path}-other`,
    });
    expect(result.state).toBe("conflict");
  });

  it("never lets a static alias establish ownership", () => {
    const result = findOwnedRoute({
      identity,
      routes: [routeOn(own, 0)],
      workingDirectoryOf: () => null,
    });
    expect(result.state).toBe("unverifiable");
  });

  it("reports a process that can't be inspected as unverifiable", () => {
    const result = findOwnedRoute({
      identity,
      routes: [routeOn(own, 10)],
      workingDirectoryOf: () => null,
    });
    expect(result.state).toBe("unverifiable");
  });

  it("reports two routes on the port as a conflict", () => {
    const result = findOwnedRoute({
      identity,
      routes: [routeOn(own, 10), routeOn(own, 11)],
      workingDirectoryOf: inCheckout,
    });
    expect(result.state).toBe("conflict");
  });
});

const page = (title: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body></body></html>`;
const answering =
  (status: number, body = page(signInTitle), location?: string): Fetcher =>
  () =>
    Promise.resolve({ status, body, location });
const origin = "https://topic.narrowleaf.localhost";

describe("probeSignIn", () => {
  it("passes for 200 and the sign-in title", async () => {
    expect(await probeSignIn(origin, undefined, answering(200))).toEqual({
      ok: true,
    });
  });

  it("asks for /sign-in on the origin", async () => {
    const seen: string[] = [];
    await probeSignIn(origin, "ca", (url, authority) => {
      seen.push(url, String(authority));
      return Promise.resolve({ status: 200, body: page(signInTitle) });
    });
    expect(seen).toEqual([`${origin}/sign-in`, "ca"]);
  });

  it("rejects a redirect even to the right page", async () => {
    const result = await probeSignIn(
      origin,
      undefined,
      answering(302, "", "/sign-in?return=%2F"),
    );
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain("redirected");
  });

  it("rejects a non-200 answer", async () => {
    expect(await probeSignIn(origin, undefined, answering(404))).toMatchObject({
      ok: false,
    });
  });

  it("rejects another title", async () => {
    const result = await probeSignIn(
      origin,
      undefined,
      answering(200, page("Not found")),
    );
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects a page with no title", async () => {
    expect(
      await probeSignIn(origin, undefined, answering(200, "<p>hi</p>")),
    ).toMatchObject({ ok: false });
  });

  it("reports a failed request, such as an untrusted certificate", async () => {
    const result = await probeSignIn(origin, undefined, () =>
      Promise.reject(new Error("self-signed certificate")),
    );
    expect(result).toEqual({
      ok: false,
      reason: "GET /sign-in failed: self-signed certificate.",
    });
  });
});

describe("anonymousVisitorCookie", () => {
  it("is the cookie the application uses to pause development-user adoption", () => {
    const source = readFileSync(
      new URL(
        "../../applications/web/application/library/session-cookie.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const name = anonymousVisitorCookie.split("=").at(0) ?? "";
    expect(name).not.toBe("");
    expect(source).toContain(`adoptionPausedCookieName = "${name}"`);
  });
});
