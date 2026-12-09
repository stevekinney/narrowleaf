import {
  AuthorizationError,
  authorizationErrorRedirect,
  type AuthRequest,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import {
  isMcpScope,
  supportedScopesIn,
  type McpScope,
} from "@narrowleaf/domain/mcp-scopes";

export const scopeRequiredMessage = "Select at least one permission.";
export const scopeWidenedMessage =
  "Choose only the permissions this app asked for.";
export const staleConsentMessage =
  "This connection request is no longer active. Start again in your client.";
export const invalidRequestMessage =
  "This connection request isn’t valid. Start again in your client.";
export const connectFailedMessage =
  "Couldn’t connect. Start again in your client.";

const maximumClientNameLength = 100;
const unnamedClient = "An unnamed application";

export type ParsedAuthorization =
  | { ok: true; authRequest: AuthRequest; requested: McpScope[] }
  | { ok: false; redirectTo: string | null };

/** The redirect target for an error: the client's own redirect URI, state and the issuer when known. */
function errorTarget(authRequest: AuthRequest) {
  return {
    redirectUri: authRequest.redirectUri,
    ...(authRequest.state === "" ? {} : { state: authRequest.state }),
    ...(authRequest.issuer === undefined ? {} : { issuer: authRequest.issuer }),
  };
}

function clientError(authRequest: AuthRequest, description: string): string {
  return authorizationErrorRedirect(
    errorTarget(authRequest),
    "invalid_scope",
    description,
  );
}

/**
 * The provider validates client, redirect URI, PKCE and resource. Narrowleaf adds the scope rule: at
 * least one scope, every one of them `mcp:read` or `mcp:capture`. A failure the redirect URI makes
 * safe goes back to the client; otherwise `redirectTo` is `null` and the page says so.
 */
export async function parseAuthorization(
  oauth: OAuthHelpers,
  request: Request,
): Promise<ParsedAuthorization> {
  let authRequest: AuthRequest;
  try {
    authRequest = await oauth.parseAuthRequest(request);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, redirectTo: error.redirectTo ?? null };
    }
    throw error;
  }
  const requested = supportedScopesIn(authRequest.scope);
  if (requested.length === 0 || requested.length !== authRequest.scope.length) {
    return {
      ok: false,
      redirectTo: clientError(
        authRequest,
        "Only mcp:read and mcp:capture can be requested.",
      ),
    };
  }
  return { ok: true, authRequest, requested };
}

/** The same-origin path and query that were validated, which is all a pending consent stores. */
export function authorizationTarget(request: Request): string {
  const url = new URL(request.url);
  return `${url.pathname}${url.search}`;
}

/** The name the client registered, trimmed, as plain text. Never a URL or markup the page trusts. */
export async function clientNameFor(
  oauth: OAuthHelpers,
  clientId: string,
): Promise<string> {
  const client = await oauth.lookupClient(clientId);
  const name = client?.clientName?.replaceAll(/\s+/g, " ").trim() ?? "";
  return name === "" ? unnamedClient : name.slice(0, maximumClientNameLength);
}

export function denialRedirect(authRequest: AuthRequest): string {
  return authorizationErrorRedirect(
    errorTarget(authRequest),
    "access_denied",
    "The request was denied.",
  );
}

/** What the form posted: the checked supported scopes, without repeats, and whether any other value came. */
export function postedScopes(form: FormData): {
  chosen: McpScope[];
  unsupported: boolean;
} {
  const values = form
    .getAll("scope")
    .filter((value): value is string => typeof value === "string");
  return {
    chosen: supportedScopesIn(values),
    unsupported: values.some((value) => !isMcpScope(value)),
  };
}
