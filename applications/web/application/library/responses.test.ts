import { RouterContextProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { requestIdContext } from "./context.ts";
import {
  buildErrorResponse,
  forbidden,
  notFound,
  serverError,
  tooManyRequests,
  unauthorized,
  unavailable,
  validationFailed,
} from "./responses.ts";

const context = new RouterContextProvider();
context.set(requestIdContext, "abc");

afterEach(() => {
  vi.restoreAllMocks();
});

test.each([
  ["notFound", notFound(context), 404],
  ["forbidden", forbidden(context), 403],
  ["unauthorized", unauthorized(context), 401],
  ["serverError", serverError(context), 500],
  ["tooManyRequests", tooManyRequests(context, 60), 429],
  ["unavailable", unavailable(context), 503],
  ["validationFailed", validationFailed({}, {}), 422],
])("%s has its status", (_name, error, status) => {
  expect(error.init?.status).toBe(status);
});

test("the helpers carry the request id", () => {
  expect(notFound(context).data).toEqual({ requestId: "abc" });
});

test("Retry-After is set only when given", () => {
  const retryAfter = (error: { init: ResponseInit | null }) =>
    new Headers(error.init?.headers).get("Retry-After");
  expect(retryAfter(tooManyRequests(context, 60))).toBe("60");
  expect(retryAfter(unavailable(context, 5))).toBe("5");
  expect(retryAfter(unavailable(context))).toBeNull();
});

test("buildErrorResponse matches the helpers", () => {
  expect(buildErrorResponse("abc", 503, 5)).toEqual(unavailable(context, 5));
});

test("validationFailed carries the field errors and the values", () => {
  expect(validationFailed({ title: "x" }, { title: "y" }).data).toEqual({
    fieldErrors: { title: "x" },
    values: { title: "y" },
  });
});

test("no helper logs", () => {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  notFound(context);
  forbidden(context);
  unauthorized(context);
  serverError(context);
  tooManyRequests(context, 1);
  unavailable(context, 1);
  validationFailed({}, {});
  expect(spy).not.toHaveBeenCalled();
});
