import { afterEach, expect, it, vi } from "vitest";
import { deriveRequestId, logRequest } from "./request-log.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function spyOnLog() {
  return vi.spyOn(console, "log").mockImplementation(() => {});
}

function lines(spy: ReturnType<typeof spyOnLog>): Record<string, unknown>[] {
  return spy.mock.calls.map(
    (call) => JSON.parse(String(call[0])) as Record<string, unknown>,
  );
}

const ok = () => Promise.resolve(new Response("ok"));

it("uses the cf-ray header as the request id", async () => {
  const spy = spyOnLog();
  const request = new Request("http://example.com/", {
    headers: { "cf-ray": "abc-LHR" },
  });
  await logRequest(request, ok);
  expect(lines(spy)).toHaveLength(1);
  expect(lines(spy)[0]).toMatchObject({
    event: "request_finished",
    requestId: "abc-LHR",
  });
});

it("derives the header value, or a UUID when there is none", () => {
  const withHeader = new Request("http://example.com/", {
    headers: { "cf-ray": "abc-LHR" },
  });
  expect(deriveRequestId(withHeader)).toBe("abc-LHR");
  expect(deriveRequestId(new Request("http://example.com/"))).toMatch(
    /^[0-9a-f-]{36}$/,
  );
});

it("generates a UUID request id without the header", async () => {
  const spy = spyOnLog();
  await logRequest(new Request("http://example.com/"), ok);
  expect(lines(spy)).toHaveLength(1);
  expect(String(lines(spy)[0]?.requestId)).toMatch(/^[0-9a-f-]{36}$/);
});

it("logs the path without the query string", async () => {
  const spy = spyOnLog();
  await logRequest(new Request("http://example.com/inbox?q=1"), ok);
  expect(lines(spy)).toHaveLength(1);
  expect(lines(spy)[0]).toMatchObject({ path: "/inbox" });
});

it("logs the method and the response status", async () => {
  const spy = spyOnLog();
  const request = new Request("http://example.com/", { method: "POST" });
  await logRequest(request, () =>
    Promise.resolve(new Response("missing", { status: 404 })),
  );
  expect(lines(spy)).toHaveLength(1);
  expect(lines(spy)[0]).toMatchObject({ method: "POST", status: 404 });
});

it("logs status 500 and rethrows the same error when handle throws", async () => {
  const spy = spyOnLog();
  const failure = new Error("boom");
  await expect(
    logRequest(new Request("http://example.com/"), () =>
      Promise.reject(failure),
    ),
  ).rejects.toBe(failure);
  expect(lines(spy)).toHaveLength(1);
  expect(lines(spy)[0]).toMatchObject({ status: 500 });
});
