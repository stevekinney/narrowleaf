import type { MiddlewareFunction } from "react-router";
import { isDataRequest } from "../data-request.ts";
import { forbidden } from "../responses.ts";

export function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

/**
 * A `GET` is safe, except a WebSocket handshake: a browser sends the cookie on a cross-site
 * handshake, so it needs this site's `Origin` before anything reads the session cookie.
 */
export function hasAllowedOrigin(request: Request): boolean {
  const own = new URL(request.url).origin;
  if (isWebSocketUpgrade(request)) return request.headers.get("Origin") === own;
  if (request.method === "GET" || request.method === "HEAD") return true;
  return request.headers.get("Origin") === own;
}

export const originCheck: MiddlewareFunction<Response> = (
  { request, context },
  next,
) => {
  if (hasAllowedOrigin(request)) return next();
  if (isWebSocketUpgrade(request) || isDataRequest(request)) {
    return new Response(null, { status: 403 });
  }
  throw forbidden(context);
};
