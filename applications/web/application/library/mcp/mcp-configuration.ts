export const mcpPath = "/mcp";
export const authorizePath = "/authorize";
export const tokenPath = "/oauth/token";
export const registrationPath = "/oauth/register";

const loopbackHosts = new Set(["localhost", "127.0.0.1"]);

function isLoopback(url: URL): boolean {
  return url.protocol === "http:" && loopbackHosts.has(url.hostname);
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
