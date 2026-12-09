import { DurableObject } from "cloudflare:workers";
import { applyMigrations } from "./migrations.ts";
import { directoryMigrations } from "./directory-migrations.ts";

export type AttemptPurpose = "sign-in" | "sign-up" | "add-passkey";

/** What an attempt remembers between `start` and `finish`: every value is a string, and sign-in's is empty. */
export type AttemptDetails = Record<string, string>;

export type TakenAttempt = {
  challenge: string;
  purpose: AttemptPurpose;
  details: AttemptDetails;
};

export type AttemptFailure = {
  error: "attempt_missing" | "attempt_expired" | "rate_limited";
};

type AttemptRow = {
  purpose: string;
  challenge: string;
  details: string;
  finish_tries: number;
  expires_at: number;
  used_at: number | null;
};

const attemptLifetimeMilliseconds = 600_000;
const finishTriesAllowed = 5;

function isPurpose(value: string): value is AttemptPurpose {
  return value === "sign-in" || value === "sign-up" || value === "add-passkey";
}

function parseDetails(text: string): AttemptDetails | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    const details: AttemptDetails = {};
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry !== "string") return null;
      details[key] = entry;
    }
    return details;
  } catch {
    return null;
  }
}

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

  /** Removes the identity only when it belongs to `userId`; the `users` row stays. */
  unlinkIdentity(provider: string, subject: string, userId: string): void {
    this.ctx.storage.sql.exec(
      "DELETE FROM identities WHERE provider = ? AND subject = ? AND user_id = ?",
      provider,
      subject,
      userId,
    );
  }

  createAttempt(input: {
    provider: string;
    purpose: AttemptPurpose;
    challenge: string;
    details: AttemptDetails;
  }): { attemptId: string; expiresAt: number } {
    const attemptId = crypto.randomUUID();
    const now = Date.now();
    const expiresAt = now + attemptLifetimeMilliseconds;
    this.ctx.storage.sql.exec(
      "INSERT INTO sign_in_attempts (id, provider, purpose, challenge, details, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      attemptId,
      input.provider,
      input.purpose,
      input.challenge,
      JSON.stringify(input.details),
      now,
      expiresAt,
    );
    return { attemptId, expiresAt };
  }

  /** Every call on a known attempt counts as a `finish` try, even one that fails. */
  takeAttempt(attemptId: string): TakenAttempt | AttemptFailure {
    const storage = this.ctx.storage;
    return storage.transactionSync(() => {
      const row = storage.sql
        .exec<AttemptRow>(
          "SELECT purpose, challenge, details, finish_tries, expires_at, used_at FROM sign_in_attempts WHERE id = ?",
          attemptId,
        )
        .toArray()[0];
      if (!row) return { error: "attempt_missing" as const };
      const tries = row.finish_tries + 1;
      storage.sql.exec(
        "UPDATE sign_in_attempts SET finish_tries = ? WHERE id = ?",
        tries,
        attemptId,
      );
      if (row.used_at !== null) return { error: "attempt_missing" as const };
      if (Date.now() >= row.expires_at) {
        return { error: "attempt_expired" as const };
      }
      if (tries > finishTriesAllowed) return { error: "rate_limited" as const };
      const details = parseDetails(row.details);
      if (details === null || !isPurpose(row.purpose)) {
        storage.sql.exec(
          "DELETE FROM sign_in_attempts WHERE id = ?",
          attemptId,
        );
        return { error: "attempt_missing" as const };
      }
      return { challenge: row.challenge, purpose: row.purpose, details };
    });
  }

  /** True only for the call that spent the attempt, so of two racing finishes exactly one wins. */
  markAttemptUsed(attemptId: string): boolean {
    const cursor = this.ctx.storage.sql.exec(
      "UPDATE sign_in_attempts SET used_at = ? WHERE id = ? AND used_at IS NULL",
      Date.now(),
      attemptId,
    );
    return cursor.rowsWritten > 0;
  }
}
