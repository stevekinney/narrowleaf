import type { RouterContextProvider } from "react-router";
import { requestIdContext } from "../context.ts";

export type JsonErrorCode =
  | "attempt_expired"
  | "attempt_missing"
  | "unknown_credential"
  | "verification_failed"
  | "rate_limited"
  | "unsupported_purpose";

const defaultRetryAfterSeconds = 60;

/** The passkey endpoints' failures, as the browser reads them (the contract's "The passkey ceremony"). */
export function jsonError(
  context: Readonly<RouterContextProvider>,
  error: JsonErrorCode,
  options: { retryAfterSeconds?: number } = {},
): Response {
  const requestId = context.get(requestIdContext);
  if (error !== "rate_limited") {
    return Response.json({ error, requestId }, { status: 400 });
  }
  const retryAfterSeconds =
    options.retryAfterSeconds ?? defaultRetryAfterSeconds;
  return Response.json(
    { error, requestId, retryAfterSeconds },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

/** A 422 whose keys are form field names and whose values are the final English copy. */
export function jsonFieldErrors(
  fieldErrors: Record<string, string>,
  values: Record<string, string>,
): Response {
  return Response.json({ fieldErrors, values }, { status: 422 });
}
