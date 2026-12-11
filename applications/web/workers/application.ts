import {
  createRequestHandler,
  RouterContextProvider,
  type ServerBuild,
} from "react-router";
import {
  cloudflareContext,
  oauthContext,
} from "../application/library/context.ts";
import { resourceFor } from "../application/library/mcp/mcp-configuration.ts";
import { providerFor } from "../application/library/mcp/provider.ts";
import { logRequest } from "../application/library/request-log.ts";

export { Directory } from "@narrowleaf/storage/directory";
// Production registers User. The OwnerStore export retains the local and preview namespaces.
export { User, User as OwnerStore } from "@narrowleaf/storage/user";

const handleRequest = createRequestHandler(
  () => import("virtual:react-router/server-build") as Promise<ServerBuild>,
  import.meta.env.MODE,
);

function handleWithRouter(
  request: Request,
  environment: Env,
  executionContext: ExecutionContext,
): Promise<Response> {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { environment, executionContext });
  // The OAuth provider sets this on the request it hands to the router, so it is only there when MCP is on.
  context.set(oauthContext, environment.OAUTH_PROVIDER ?? null);
  return handleRequest(request, context);
}

/**
 * The OAuth provider wraps the one `fetch`: it answers the token, registration, discovery and `/mcp`
 * paths itself and hands everything else, including `/authorize`, to React Router. When MCP is off
 * for this request, React Router gets all of it.
 */
export default {
  fetch(request, environment, executionContext) {
    return logRequest(request, () => {
      const resource = resourceFor(request, environment);
      const provider =
        resource === null ? null : providerFor(resource, handleWithRouter);
      return provider === null
        ? handleWithRouter(request, environment, executionContext)
        : provider.fetch(request, environment, executionContext);
    });
  },
} satisfies ExportedHandler<Env>;
