import type { MiddlewareFunction } from "react-router";
import { requestIdContext } from "../context.ts";
import { deriveRequestId } from "../request-log.ts";

export const requestIdMiddleware: MiddlewareFunction<Response> = (
  { request, context },
  next,
) => {
  context.set(requestIdContext, deriveRequestId(request));
  return next();
};
