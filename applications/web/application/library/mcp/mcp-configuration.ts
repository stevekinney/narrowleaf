export const mcpPath = "/mcp";
export const authorizePath = "/authorize";
export const tokenPath = "/oauth/token";
export const registrationPath = "/oauth/register";

const loopbackHosts = new Set(["localhost", "127.0.0.1"]);

/**
 * This machine only: `localhost` and `127.0.0.1` over http, and any `*.localhost` name over http or
 * https, which is how each checkout's named address looks (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
 * Names under `localhost` never resolve off this machine (RFC 6761).
 */
function isLoopback(url: URL): boolean {
  if (url.protocol === "http:" && loopbackHosts.has(url.hostname)) return true;
  const named = url.hostname.endsWith(".localhost");
  return named && (url.protocol === "http:" || url.protocol === "https:");
}

/** The deployed value, or an empty string when it is unset. */
function configuredResource(environment: Env): string {
  const value: string = environment.MCP_RESOURCE_URL;
  return value.trim();
}

/**
 * The canonical MCP resource for this request, or `null` when MCP is off: the web application keeps
 * working and every OAuth and MCP path falls through to it. A deployed environment names its
 * resource in `MCP_RESOURCE_URL` and is served only on that origin; localhost serves its own origin
 * (documentation/mcp-deployment.md).
 */
export function resourceFor(request: Request, environment: Env): string | null {
  const requested = new URL(request.url);
  const configured = configuredResource(environment);
  if (configured === "") {
    return isLoopback(requested) ? `${requested.origin}${mcpPath}` : null;
  }
  try {
    const resource = new URL(configured);
    return resource.origin === requested.origin ? configured : null;
  } catch {
    return null;
  }
}
