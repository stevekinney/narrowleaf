import { isMcpScope, type McpScope } from "@narrowleaf/domain/mcp-scopes";

// Connected MCP clients and pending consents live in one person's object, so no row names an owner
// (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md). Every function here is
// synchronous and runs inside the caller's `transactionSync`, so a check and the work it guards
// never have an asynchronous gap between them.

export const consentLifetimeMilliseconds = 600_000;
const maximumPendingConsents = 20;

export type McpGrant = {
  id: string;
  clientName: string;
  scopes: McpScope[];
  createdAt: number;
  providerGrantId: string | null;
};

type GrantRow = {
  id: string;
  client_name: string;
  scopes: string;
  created_at: number;
  revoked_at: number | null;
  provider_grant_id: string | null;
};

const grantColumns =
  "id, client_name, scopes, created_at, revoked_at, provider_grant_id";

export type PendingConsent = { authorizationUrl: string };

/** Why a grant can't do what a call asked: unknown or revoked is 401, a missing scope is 403. */
export type GrantRefusal = { status: 401 } | { status: 403 };

type Bump = () => number;

function parseScopes(text: string): McpScope[] {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter(isMcpScope) : [];
  } catch {
    return [];
  }
}

function toGrant(row: GrantRow): McpGrant {
  return {
    id: row.id,
    clientName: row.client_name,
    scopes: parseScopes(row.scopes),
    createdAt: row.created_at,
    providerGrantId: row.provider_grant_id,
  };
}

function findRow(sql: SqlStorage, id: string): GrantRow | undefined {
  return sql
    .exec<GrantRow>(`SELECT ${grantColumns} FROM mcp_grants WHERE id = ?`, id)
    .toArray()[0];
}

/** The grant, whether or not it was revoked. */
export function findGrant(
  sql: SqlStorage,
  id: string,
): (McpGrant & { revoked: boolean }) | null {
  const row = findRow(sql, id);
  if (row === undefined) return null;
  return { ...toGrant(row), revoked: row.revoked_at !== null };
}

/** Active grants, newest first, then by id. */
export function listActiveGrants(sql: SqlStorage): McpGrant[] {
  return sql
    .exec<GrantRow>(
      `SELECT ${grantColumns} FROM mcp_grants WHERE revoked_at IS NULL ORDER BY created_at DESC, id ASC`,
    )
    .toArray()
    .map(toGrant);
}

/**
 * The check every MCP operation starts with: the exact grant is active and holds the scope. The
 * scope comes from the stored grant, never from the token the caller presented.
 */
export function refuseGrant(
  sql: SqlStorage,
  grantId: string,
  scope: McpScope,
): GrantRefusal | null {
  const row = findRow(sql, grantId);
  if (row === undefined || row.revoked_at !== null) return { status: 401 };
  return parseScopes(row.scopes).includes(scope) ? null : { status: 403 };
}

export function insertGrant(
  sql: SqlStorage,
  input: { clientName: string; scopes: readonly McpScope[]; now: number },
): string {
  const id = crypto.randomUUID();
  sql.exec(
    "INSERT INTO mcp_grants (id, client_name, scopes, created_at, revoked_at, provider_grant_id) VALUES (?, ?, ?, ?, NULL, NULL)",
    id,
    input.clientName,
    JSON.stringify(input.scopes),
    input.now,
  );
  return id;
}

/**
 * Revokes one grant. Unknown is `null`; a repeat changes nothing and bumps nothing, and both
 * answers carry the provider grant to clean up.
 */
export function revokeGrant(
  sql: SqlStorage,
  bump: Bump,
  input: { id: string; now: number },
): { revoked: boolean; providerGrantId: string | null } | null {
  const row = findRow(sql, input.id);
  if (row === undefined) return null;
  if (row.revoked_at !== null) {
    return { revoked: false, providerGrantId: row.provider_grant_id };
  }
  sql.exec(
    "UPDATE mcp_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
    input.now,
    input.id,
  );
  bump();
  return { revoked: true, providerGrantId: row.provider_grant_id };
}

export type LinkResult = "linked" | "already-linked" | "refused";

/**
 * Binds the provider's grant to ours on the first exchange. A revoked or unknown grant never
 * binds, and a grant already bound to another provider grant refuses.
 */
export function linkProviderGrant(
  sql: SqlStorage,
  bump: Bump,
  input: { id: string; providerGrantId: string },
): LinkResult {
  const row = findRow(sql, input.id);
  if (row === undefined || row.revoked_at !== null) return "refused";
  if (row.provider_grant_id === input.providerGrantId) return "already-linked";
  if (row.provider_grant_id !== null) return "refused";
  sql.exec(
    "UPDATE mcp_grants SET provider_grant_id = ? WHERE id = ? AND revoked_at IS NULL AND provider_grant_id IS NULL",
    input.providerGrantId,
    input.id,
  );
  bump();
  return "linked";
}

/** A refresh may only continue a grant that is active and already bound to this provider grant. */
export function isLinkedAndActive(
  sql: SqlStorage,
  input: { id: string; providerGrantId: string },
): boolean {
  const row = findRow(sql, input.id);
  return (
    row !== undefined &&
    row.revoked_at === null &&
    row.provider_grant_id === input.providerGrantId
  );
}

export function createPending(
  sql: SqlStorage,
  bump: Bump,
  input: {
    authorizationUrl: string;
    bindingHash: string;
    now: number;
  },
): { reference: string; expiresAt: number } {
  const { now } = input;
  const reference = crypto.randomUUID();
  const expiresAt = now + consentLifetimeMilliseconds;
  sql.exec("DELETE FROM mcp_pending_consents WHERE expires_at <= ?", now);
  sql.exec(
    `DELETE FROM mcp_pending_consents WHERE id IN (
       SELECT id FROM mcp_pending_consents ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?
     )`,
    maximumPendingConsents - 1,
  );
  sql.exec(
    "INSERT INTO mcp_pending_consents (id, binding_hash, authorization_url, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    reference,
    input.bindingHash,
    input.authorizationUrl,
    now,
    expiresAt,
  );
  bump();
  return { reference, expiresAt };
}

/** The pending consent for this reference and this browser, while it is live. Nothing changes. */
export function peekPending(
  sql: SqlStorage,
  input: { reference: string; bindingHash: string; now: number },
): PendingConsent | null {
  const row = sql
    .exec<{ authorization_url: string }>(
      "SELECT authorization_url FROM mcp_pending_consents WHERE id = ? AND binding_hash = ? AND expires_at > ?",
      input.reference,
      input.bindingHash,
      input.now,
    )
    .toArray()[0];
  return row === undefined ? null : { authorizationUrl: row.authorization_url };
}

/** Uses the consent up: the row is deleted, so a second try finds nothing. */
export function consumePending(
  sql: SqlStorage,
  bump: Bump,
  input: { reference: string; bindingHash: string; now: number },
): PendingConsent | null {
  const found = peekPending(sql, input);
  if (found === null) return null;
  sql.exec("DELETE FROM mcp_pending_consents WHERE id = ?", input.reference);
  bump();
  return found;
}
