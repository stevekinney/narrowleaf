import { afterEach, expect, it, vi } from "vitest";
import { log } from "./log.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("writes one JSON line with the event and the fields", () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  log("request_finished", { requestId: "abc", status: 200 });
  expect(spy).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(spy.mock.calls[0]?.[0]))).toEqual({
    event: "request_finished",
    requestId: "abc",
    status: 200,
  });
});
