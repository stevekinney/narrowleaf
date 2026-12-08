import { exports } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
});

test("one request_finished line is logged per request", async () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  await exports.default.fetch("http://example.com/?q=1", {
    redirect: "manual",
    headers: { "cf-ray": "abc-LHR" },
  });
  const lines = spy.mock.calls
    .map((call) => String(call[0]))
    .filter((line) => line.includes("request_finished"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({
    event: "request_finished",
    requestId: "abc-LHR",
    method: "GET",
    path: "/",
  });
  expect(typeof lines[0]?.status).toBe("number");
});
