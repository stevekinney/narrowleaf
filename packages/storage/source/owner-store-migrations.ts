import type { MigrationStep } from "./migrations.ts";

export const ownerStoreMigrations: MigrationStep[] = [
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
];
