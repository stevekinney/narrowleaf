import { RouterContextProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { handleError } from "./entry.server.tsx";
import { requestIdContext } from "./library/context.ts";
import { deriveRequestId } from "./library/request-log.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function lines(spy: { mock: { calls: unknown[][] } }): unknown[] {
  return spy.mock.calls.map((call) => {
    const parsed: unknown = JSON.parse(String(call[0]));
    return parsed;
  });
}

test("an unexpected error logs one request_failed line without a stack", () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  const context = new RouterContextProvider();
  context.set(requestIdContext, "abc");
  handleError(new Error("boom"), {
    request: new Request("http://example.com/"),
    context,
    params: {},
  });
  expect(lines(spy)).toEqual([
    { event: "request_failed", requestId: "abc", status: 500, message: "boom" },
  ]);
});

test("without an id on the context it derives one from the request", () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  const request = new Request("http://example.com/", {
    headers: { "cf-ray": "8f3a91c24be7aa01-IAD" },
  });
  handleError("not an error", {
    request,
    context: new RouterContextProvider(),
    params: {},
  });
  expect(lines(spy)).toEqual([
    {
      event: "request_failed",
      requestId: deriveRequestId(request),
      status: 500,
      message: "not an error",
    },
  ]);
});

test("an aborted request logs nothing", () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  const controller = new AbortController();
  controller.abort();
  handleError(new Error("boom"), {
    request: new Request("http://example.com/", { signal: controller.signal }),
    context: new RouterContextProvider(),
    params: {},
  });
  expect(spy).not.toHaveBeenCalled();
});
