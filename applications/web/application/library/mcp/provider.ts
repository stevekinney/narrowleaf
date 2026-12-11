import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { mcpScopes } from "@narrowleaf/domain/mcp-scopes";
import { log } from "../log.ts";
import {
  authorizePath,
  mcpPath,
  registrationPath,
  tokenPath,
} from "./mcp-configuration.ts";
import { createMcpApiHandler } from "./mcp-handler.ts";
import { createTokenExchangeCallback } from "./token-exchange.ts";

type Router = (
  request: Request,
  environment: Env,
  executionContext: ExecutionContext,
) => Promise<Response>;

const providers = new Map<string, OAuthProvider<Env> | null>();

/**
 * One provider per canonical resource, made on first use. A resource the provider refuses (a
 * malformed deployed value, say) is logged once and leaves MCP off, so the web application still
 * starts. Everything outside the OAuth and MCP paths goes to `router` (React Router).
 */
export function providerFor(
  resource: string,
  router: Router,
): OAuthProvider<Env> | null {
  const known = providers.get(resource);
  if (known !== undefined) return known;
  try {
    const provider = new OAuthProvider<Env>({
      apiRoute: mcpPath,
      apiHandler: createMcpApiHandler({ resource }),
      defaultHandler: { fetch: router },
      authorizeEndpoint: authorizePath,
      tokenEndpoint: tokenPath,
      clientRegistrationEndpoint: registrationPath,
      scopesSupported: [...mcpScopes],
      requiredScopes: [...mcpScopes],
      resourceMetadata: {
        resource,
        authorization_servers: [new URL(resource).origin],
        bearer_methods_supported: ["header"],
        resource_name: "Narrowleaf",
      },
      tokenExchangeCallback: createTokenExchangeCallback(),
    });
    providers.set(resource, provider);
    return provider;
  } catch (error) {
    log("mcp_configuration_invalid", {
      requestId: "startup",
      message: error instanceof Error ? error.message : "unknown",
    });
    providers.set(resource, null);
    return null;
  }
}
