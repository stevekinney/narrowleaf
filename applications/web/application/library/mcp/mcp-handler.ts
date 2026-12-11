import { callDurableObject } from "../durable-object-call.ts";
import { log } from "../log.ts";
import { deriveRequestId } from "../request-log.ts";
import { mcpPath } from "./mcp-configuration.ts";
import {
  parseGrantProperties,
  resolveOwnerFromGrant,
  type GrantProperties,
  type OwnerResolver,
} from "./owner-boundary.ts";

type HandlerOptions = {
  resource: string;
  resolveOwner?: OwnerResolver;
};

/** The 401 for a bearer the provider accepted but the grant no longer backs, with the resource challenge. */
function invalidTokenResponse(requestId: string, resource: string): Response {
  const url = new URL(resource);
  const metadata = `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
  return new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer error="invalid_token", error_description="This connection was disconnected.", resource_metadata="${metadata}"`,
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
  });
}

function unavailableResponse(requestId: string): Response {
  return new Response(null, {
    status: 503,
    headers: { "Retry-After": "5", "X-Request-Id": requestId },
  });
}

async function grantIsActive(
  user: ReturnType<OwnerResolver>,
  properties: GrantProperties,
  requestId: string,
): Promise<boolean> {
  const grant = await callDurableObject(
    async () => await user.getMcpGrant(properties.applicationGrantId),
    { requestId },
  );
  return grant !== null && !grant.revoked;
}

/**
 * The provider has already verified the bearer token and decrypted its grant properties. This turns
 * them into one owner's store and refuses a grant that was disconnected before it dispatches
 * anything. The tools check the exact grant again inside the store call, so a disconnect that wins
 * between the two does no work (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md).
 */
export function createMcpApiHandler({
  resource,
  resolveOwner = resolveOwnerFromGrant,
}: HandlerOptions) {
  const hostname = new URL(resource).hostname;
  return {
    async fetch(
      request: Request,
      environment: Env,
      executionContext: ExecutionContext,
    ): Promise<Response> {
      const requestId = deriveRequestId(request);
      const properties = parseGrantProperties(executionContext.props);
      if (properties === null) return invalidTokenResponse(requestId, resource);
      const user = resolveOwner(environment, properties);
      try {
        if (!(await grantIsActive(user, properties, requestId))) {
          return invalidTokenResponse(requestId, resource);
        }
      } catch {
        log("mcp_grant_check_failed", { requestId });
        return unavailableResponse(requestId);
      }
      // Loaded here, not at the top, so a request that never reaches `/mcp` (every page) doesn't
      // pay for the MCP SDK on a cold start.
      const [{ createMcpHandler }, { createInboxServer }] = await Promise.all([
        import("agents/mcp/server"),
        import("./mcp-tools.ts"),
      ]);
      const handler = createMcpHandler(
        () =>
          createInboxServer({
            user,
            applicationGrantId: properties.applicationGrantId,
            requestId,
          }),
        {
          route: mcpPath,
          corsOptions: false,
          allowedHostnames: [hostname],
          allowedOriginHostnames: [hostname],
        },
      );
      return await handler(request, environment, executionContext);
    },
  };
}
