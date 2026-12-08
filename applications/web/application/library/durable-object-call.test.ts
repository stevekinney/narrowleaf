import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { requestIdContext } from "./context.ts";
import { callDurableObject } from "./durable-object-call.ts";
import { buildErrorResponse, notFound } from "./responses.ts";

const options = { requestId: "abc" };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

function rejecting(reason: unknown): () => Promise<never> {
  return vi.fn<() => Promise<never>>().mockRejectedValue(reason);
}

test("an operation that never settles becomes a 503 after the timeout", async () => {
  const operation = vi.fn(() => new Promise<never>(() => {}));
  const settled = rejection(callDurableObject(operation, options));
  await vi.advanceTimersByTimeAsync(5000);
  expect(await settled).toEqual(buildErrorResponse("abc", 503, 5));
  expect(operation).toHaveBeenCalledTimes(1);
});

test("a retryable error is retried once and the second result returned", async () => {
  const operation = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(Object.assign(new Error("x"), { retryable: true }))
    .mockResolvedValueOnce("ok");
  expect(await callDurableObject(operation, options)).toBe("ok");
  expect(operation).toHaveBeenCalledTimes(2);
});

test("two retryable failures end in a 500", async () => {
  const operation = vi.fn(() =>
    Promise.reject(Object.assign(new Error("x"), { retryable: true })),
  );
  const error = await rejection(callDurableObject(operation, options));
  expect(error).toEqual(buildErrorResponse("abc", 500));
  expect(operation).toHaveBeenCalledTimes(2);
});

test("an overloaded error is a 503 with no retry", async () => {
  const operation = vi.fn(() =>
    Promise.reject(
      Object.assign(new Error("x"), { retryable: true, overloaded: true }),
    ),
  );
  const error = await rejection(callDurableObject(operation, options));
  expect(error).toEqual(buildErrorResponse("abc", 503, 5));
  expect(operation).toHaveBeenCalledTimes(1);
});

test("any other error is a 500", async () => {
  const operation = () => Promise.reject(new Error("boom"));
  const error = await rejection(callDurableObject(operation, options));
  expect(error).toEqual(buildErrorResponse("abc", 500));
});

test("a thrown data() result or Response is rethrown unchanged", async () => {
  const context = new RouterContextProvider();
  context.set(requestIdContext, "abc");
  const thrownData = notFound(context);
  const thrownResponse = new Response(null, { status: 404 });
  expect(
    await rejection(callDurableObject(rejecting(thrownData), options)),
  ).toBe(thrownData);
  expect(
    await rejection(callDurableObject(rejecting(thrownResponse), options)),
  ).toBe(thrownResponse);
});
