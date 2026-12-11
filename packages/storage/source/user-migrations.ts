import type { MigrationStep } from "./migrations.ts";

export const userMigrations: MigrationStep[] = [
  {
    statements: [
      "CREATE TABLE metadata (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL DEFAULT 0)",
      "INSERT INTO metadata (id, version) VALUES (1, 0)",
      `CREATE TABLE profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        user_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        time_zone TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE passkeys (
        credential_id TEXT PRIMARY KEY,
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL,
        transports TEXT NOT NULL,
        aaguid TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      )`,
      `CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        secret_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER
      )`,
      `CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('inbox', 'done')),
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        version INTEGER NOT NULL
      )`,
      "CREATE INDEX tasks_inbox ON tasks (status, created_at DESC, id)",
      "CREATE INDEX tasks_done ON tasks (status, completed_at DESC, id)",
      "CREATE TABLE write_limit (id INTEGER PRIMARY KEY CHECK (id = 1), window_started_at INTEGER NOT NULL, count INTEGER NOT NULL)",
    ],
  },
  // Authored next actions, each linked to the capture it came from
  // (documentation/decisions/0033-link-next-actions-to-original-captures.md).
  // Additive: no existing row or timestamp changes, and no action is minted.
  {
    statements: [
      `CREATE TABLE next_actions (
        id TEXT PRIMARY KEY,
        source_task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id),
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        version INTEGER NOT NULL
      )`,
      "CREATE INDEX next_actions_open ON next_actions (created_at DESC, id) WHERE completed_at IS NULL",
      "CREATE INDEX next_actions_done ON next_actions (completed_at DESC, id) WHERE completed_at IS NOT NULL",
    ],
  },
  // Connected MCP clients and the consent requests waiting on a person
  // (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md). Additive: the grant id
  // is ours and opaque, `provider_grant_id` links the OAuth provider's own grant after the first
  // token exchange, and a revoked row stays so the next call can be told apart from an unknown one.
  // A pending consent holds only the validated authorization URL and a hash of the browser's
  // binding secret; it is deleted when it is used or expires.
  {
    statements: [
      `CREATE TABLE mcp_grants (
        id TEXT PRIMARY KEY,
        client_name TEXT NOT NULL,
        scopes TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        provider_grant_id TEXT
      )`,
      "CREATE INDEX mcp_grants_active ON mcp_grants (created_at DESC, id) WHERE revoked_at IS NULL",
      `CREATE TABLE mcp_pending_consents (
        id TEXT PRIMARY KEY,
        binding_hash TEXT NOT NULL,
        authorization_url TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    ],
  },
];
