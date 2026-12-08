import { DurableObject } from "cloudflare:workers";
import { applyMigrations } from "./migrations.ts";
import { directoryMigrations } from "./directory-migrations.ts";

// Maps sign-in identities to user ids (documentation/decisions/0004-durable-object-per-person.md).
export class Directory extends DurableObject<unknown> {
  constructor(state: DurableObjectState, environment: unknown) {
    super(state, environment);
    void state.blockConcurrencyWhile(() => {
      applyMigrations(state.storage, directoryMigrations, {
        className: "Directory",
      });
      return Promise.resolve();
    });
  }

  findUser(provider: string, subject: string): string | null {
    const row = this.ctx.storage.sql
      .exec<{ user_id: string }>(
        "SELECT user_id FROM identities WHERE provider = ? AND subject = ?",
        provider,
        subject,
      )
      .toArray()[0];
    return row?.user_id ?? null;
  }

  hasUser(userId: string): boolean {
    return (
      this.ctx.storage.sql
        .exec("SELECT 1 FROM users WHERE user_id = ?", userId)
        .toArray().length > 0
    );
  }

  linkIdentity(
    provider: string,
    subject: string,
    userId: string,
  ): { ok: true } | { error: "identity_taken" } {
    const storage = this.ctx.storage;
    return storage.transactionSync(() => {
      const owner = this.findUser(provider, subject);
      if (owner !== null) {
        return owner === userId
          ? { ok: true as const }
          : { error: "identity_taken" as const };
      }
      const now = Date.now();
      storage.sql.exec(
        "INSERT OR IGNORE INTO users (user_id, created_at) VALUES (?, ?)",
        userId,
        now,
      );
      storage.sql.exec(
        "INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)",
        provider,
        subject,
        userId,
        now,
      );
      return { ok: true as const };
    });
  }
}
