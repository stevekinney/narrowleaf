import type { MigrationStep } from "./migrations.ts";

export const directoryMigrations: MigrationStep[] = [
  {
    statements: [
      `CREATE TABLE users (
        user_id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE identities (
        provider TEXT NOT NULL,
        subject TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (provider, subject)
      )`,
      "CREATE INDEX identities_by_user ON identities (user_id)",
      `CREATE TABLE sign_in_attempts (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK (purpose IN ('sign-in', 'sign-up', 'add-passkey')),
        challenge TEXT NOT NULL,
        details TEXT NOT NULL,
        finish_tries INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      )`,
    ],
  },
];
