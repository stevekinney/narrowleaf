import type { RouterContextProvider } from "react-router";
import { data } from "react-router";
import { requestIdContext } from "./context.ts";

type Context = Readonly<RouterContextProvider>;

export function buildErrorResponse(
  requestId: string,
  status: number,
  retryAfterSeconds?: number,
) {
  if (retryAfterSeconds === undefined) return data({ requestId }, { status });
  return data(
    { requestId },
    { status, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

export function notFound(context: Context) {
  return buildErrorResponse(context.get(requestIdContext), 404);
}

export function forbidden(context: Context) {
  return buildErrorResponse(context.get(requestIdContext), 403);
}

export function unauthorized(context: Context) {
  return buildErrorResponse(context.get(requestIdContext), 401);
}

export function serverError(context: Context) {
  return buildErrorResponse(context.get(requestIdContext), 500);
}

export function tooManyRequests(context: Context, retryAfterSeconds: number) {
  return buildErrorResponse(
    context.get(requestIdContext),
    429,
    retryAfterSeconds,
  );
}

export function unavailable(context: Context, retryAfterSeconds?: number) {
  return buildErrorResponse(
    context.get(requestIdContext),
    503,
    retryAfterSeconds,
  );
}

export function validationFailed(
  fieldErrors: Record<string, string>,
  values: Record<string, string>,
) {
  return data({ fieldErrors, values }, { status: 422 });
}
