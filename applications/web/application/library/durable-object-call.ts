import { buildErrorResponse } from "./responses.ts";

const defaultTimeoutMilliseconds = 5000;

class CallTimeout extends Error {}

function isThrownResponse(error: unknown): boolean {
  if (error instanceof Response) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "type") === "DataWithResponseInit" &&
    "data" in error &&
    "init" in error
  );
}

/** The status a thrown response or `data()` carries, or `null` for anything else. */
export function thrownStatus(error: unknown): number | null {
  if (error instanceof Response) return error.status;
  if (typeof error !== "object" || error === null) return null;
  const init: unknown = Reflect.get(error, "init");
  if (typeof init !== "object" || init === null) return null;
  const status: unknown = Reflect.get(init, "status");
  return typeof status === "number" ? status : null;
}

function hasFlag(error: unknown, flag: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, flag) === true
  );
}

async function attempt<Result>(
  operation: () => Promise<Result>,
  timeoutMilliseconds: number,
): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new CallTimeout());
    }, timeoutMilliseconds);
  });
  try {
    return await Promise.race([operation(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function classify(error: unknown, requestId: string): unknown {
  if (isThrownResponse(error)) return error;
  if (error instanceof CallTimeout || hasFlag(error, "overloaded")) {
    return buildErrorResponse(requestId, 503, 5);
  }
  return buildErrorResponse(requestId, 500);
}

/** Races a timeout, retries once for a retryable error that isn't an overload, and maps failures to 503 or 500. */
export async function callDurableObject<Result>(
  operation: () => Promise<Result>,
  options: { requestId: string; timeoutMilliseconds?: number },
): Promise<Result> {
  const { requestId, timeoutMilliseconds = defaultTimeoutMilliseconds } =
    options;
  try {
    return await attempt(operation, timeoutMilliseconds);
  } catch (error) {
    const retryable =
      hasFlag(error, "retryable") && !hasFlag(error, "overloaded");
    if (!retryable || isThrownResponse(error)) {
      throw classify(error, requestId);
    }
  }
  try {
    return await attempt(operation, timeoutMilliseconds);
  } catch (error) {
    throw classify(error, requestId);
  }
}
