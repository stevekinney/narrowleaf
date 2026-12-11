import {
  GrantType,
  OAuthError,
  type TokenExchangeCallbackOptions,
} from "@cloudflare/workers-oauth-provider";
import { callDurableObject } from "../durable-object-call.ts";
import { log } from "../log.ts";
import {
  parseGrantProperties,
  resolveOwnerFromGrant,
  type GrantProperties,
  type OwnerResolver,
} from "./owner-boundary.ts";

function invalidGrant(description: string): OAuthError {
  return new OAuthError("invalid_grant", { description, statusCode: 400 });
}

function temporarilyUnavailable(): OAuthError {
  return new OAuthError("temporarily_unavailable", {
    description: "Try again shortly.",
    statusCode: 503,
    headers: { "Retry-After": "5" },
  });
}

/** The first exchange binds the provider's grant to ours; a refresh continues only a bound, active grant. */
async function acceptExchange(
  user: ReturnType<OwnerResolver>,
  properties: GrantProperties,
  options: { grantType: GrantType; providerGrantId: string; requestId: string },
): Promise<boolean> {
  const { applicationGrantId } = properties;
  const { providerGrantId, requestId } = options;
  if (options.grantType === GrantType.AUTHORIZATION_CODE) {
    const linked = await callDurableObject(
      async () =>
        await user.linkMcpProviderGrant(applicationGrantId, providerGrantId),
      { requestId },
    );
    return linked !== "refused";
  }
  return await callDurableObject(
    async () =>
      await user.isMcpGrantLinked(applicationGrantId, providerGrantId),
    { requestId },
  );
}

/**
 * Runs on every code exchange and every refresh. The app grant decides, never the client or the
 * provider's own record: a missing, revoked or mislinked grant is `invalid_grant`, which also
 * revokes the provider grant, and a store that is only slow is `temporarily_unavailable`, which
 * leaves the grant alone (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md).
 */
export function createTokenExchangeCallback(
  resolveOwner: OwnerResolver = resolveOwnerFromGrant,
) {
  return async (options: TokenExchangeCallbackOptions<Env>): Promise<void> => {
    const properties = parseGrantProperties(options.props);
    if (properties?.ownerId !== options.userId) {
      throw invalidGrant("The grant is no longer valid.");
    }
    const requestId = crypto.randomUUID();
    let accepted: boolean;
    try {
      accepted = await acceptExchange(
        resolveOwner(options.env, properties),
        properties,
        {
          grantType: options.grantType,
          providerGrantId: options.grantId,
          requestId,
        },
      );
    } catch {
      log("mcp_token_exchange_unavailable", { requestId });
      throw temporarilyUnavailable();
    }
    if (!accepted) throw invalidGrant("The grant is no longer valid.");
  };
}
