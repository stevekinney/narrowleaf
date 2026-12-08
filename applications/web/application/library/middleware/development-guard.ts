import type { MiddlewareFunction } from "react-router";
import { cloudflareContext } from "../context.ts";
import { isDataRequest } from "../data-request.ts";
import { developmentUserName } from "../development-user.ts";
import { unavailable } from "../responses.ts";

export function guardRefuses(
  environment: object,
  isDevelopmentBuild: boolean,
): boolean {
  return !isDevelopmentBuild && developmentUserName(environment) !== undefined;
}

export const developmentGuard: MiddlewareFunction<Response> = (
  { request, context },
  next,
) => {
  const { environment } = context.get(cloudflareContext);
  if (!guardRefuses(environment, import.meta.env.DEV)) return next();
  if (isDataRequest(request)) return new Response(null, { status: 503 });
  throw unavailable(context);
};
