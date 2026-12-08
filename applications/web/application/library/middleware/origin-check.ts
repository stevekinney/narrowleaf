import type { MiddlewareFunction } from "react-router";
import { isDataRequest } from "../data-request.ts";
import { forbidden } from "../responses.ts";

export function hasAllowedOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  return request.headers.get("Origin") === new URL(request.url).origin;
}

export const originCheck: MiddlewareFunction<Response> = (
  { request, context },
  next,
) => {
  if (hasAllowedOrigin(request)) return next();
  if (isDataRequest(request)) return new Response(null, { status: 403 });
  throw forbidden(context);
};
