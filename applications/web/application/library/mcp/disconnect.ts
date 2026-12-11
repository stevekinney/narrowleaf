import {
  OAuthError,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import type { User } from "@narrowleaf/storage/user";
import { callDurableObject } from "../durable-object-call.ts";
import { log } from "../log.ts";

type Input = {
  user: DurableObjectStub<User>;
  ownerId: string;
  grantId: string;
  /** `null` when MCP is off, so there is no provider grant to clean up. */
  oauth: OAuthHelpers | null;
  requestId: string;
};

function failureCode(error: unknown): string {
  if (error instanceof OAuthError) return error.code;
  return error instanceof Error ? error.name : "unknown";
}

/**
 * Disconnects one approval. The durable revocation in the person's own store comes first and is
 * the only thing that decides the answer: once it holds, the next call with this grant is refused
 * even if the provider still accepts the token. Cleaning up the provider's grant afterwards is best
 * effort, and a failure is logged (request id and failure code, never a token) and never undoes the
 * revocation (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md).
 *
 * An id this person doesn't hold is `unknown`, the same answer for another person's id and one that
 * never existed. A repeat of a finished revocation is `disconnected` again.
 */
export async function disconnectGrant(
  input: Input,
): Promise<"disconnected" | "unknown"> {
  const { user, ownerId, grantId, oauth, requestId } = input;
  const revoked = await callDurableObject(
    async () => await user.revokeMcpGrant(grantId),
    { requestId },
  );
  if (revoked === null) return "unknown";
  if (revoked.providerGrantId !== null && oauth !== null) {
    try {
      await oauth.revokeGrant(revoked.providerGrantId, ownerId);
    } catch (error) {
      log("mcp_provider_cleanup_failed", {
        requestId,
        code: failureCode(error),
      });
    }
  }
  return "disconnected";
}
