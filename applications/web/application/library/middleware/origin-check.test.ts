import { exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { hasAllowedOrigin } from "./origin-check.ts";

const url = "http://example.com/";

test.each(["GET", "HEAD"])("%s needs no Origin", (method) => {
  expect(hasAllowedOrigin(new Request(url, { method }))).toBe(true);
});

test("a POST from the same origin passes", () => {
  const request = new Request(url, {
    method: "POST",
    headers: { Origin: "http://example.com" },
  });
  expect(hasAllowedOrigin(request)).toBe(true);
});

test.each(["POST", "PUT", "PATCH", "DELETE"])(
  "%s without an Origin fails",
  (method) => {
    expect(hasAllowedOrigin(new Request(url, { method }))).toBe(false);
  },
);

test.each(["null", "https://example.com"])("Origin %s fails", (origin) => {
  const request = new Request(url, {
    method: "POST",
    headers: { Origin: origin },
  });
  expect(hasAllowedOrigin(request)).toBe(false);
});

function post(path: string, origin: string): Promise<Response> {
  return exports.default.fetch(`http://example.com${path}`, {
    method: "POST",
    headers: { Origin: origin },
  });
}

test("a foreign Origin gets the 403 page through the Worker", async () => {
  const response = await post("/no-such-page", "https://example.com");
  expect(response.status).toBe(403);
  const html = (await response.text()).replaceAll("&#x27;", "'");
  expect(html).toContain("That request didn't come from Narrowleaf");
});

test("a foreign Origin on a data request gets an empty 403", async () => {
  const response = await post("/no-such-page.data", "https://example.com");
  expect(response.status).toBe(403);
  expect(await response.text()).toBe("");
});

test("the application's own Origin reaches the 404", async () => {
  const response = await post("/no-such-page", "http://example.com");
  expect(response.status).toBe(404);
});

test("a WebSocket handshake needs this site's Origin even though it is a GET", () => {
  const upgrade = { Upgrade: "websocket" };
  expect(hasAllowedOrigin(new Request(url, { headers: upgrade }))).toBe(false);
  expect(
    hasAllowedOrigin(
      new Request(url, {
        headers: { ...upgrade, Origin: "https://evil.test" },
      }),
    ),
  ).toBe(false);
  expect(
    hasAllowedOrigin(
      new Request(url, {
        headers: { ...upgrade, Origin: "http://example.com" },
      }),
    ),
  ).toBe(true);
});
