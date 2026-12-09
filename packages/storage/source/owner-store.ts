import { DurableObject } from "cloudflare:workers";
import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import type { Task, TaskStatus } from "@narrowleaf/domain/task";
import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import { applyMigrations } from "./migrations.ts";
import { ownerStoreMigrations } from "./owner-store-migrations.ts";
import {
  constantTimeEqual,
  decodeSecret,
  encodeBase64Url,
  fromHexadecimal,
  hashSecret,
  secretByteLength,
} from "./session-secret.ts";

const sessionLifetimeMilliseconds = 2_592_000_000;
const defaultListLimit = 20;
const maximumListLimit = 100;

type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  created_at: number;
  completed_at: number | null;
  version: number;
};

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    version: row.version,
  };
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return defaultListLimit;
  return Math.min(maximumListLimit, Math.max(1, Math.trunc(limit)));
}

export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  name: string;
  lastUsedAt: number | null;
};

type NewOwner = { userId: string; displayName: string; timeZone: string };

// One person's data (documentation/decisions/0004-durable-object-per-person.md).
export class OwnerStore extends DurableObject<unknown> {
  constructor(state: DurableObjectState, environment: unknown) {
    super(state, environment);
    void state.blockConcurrencyWhile(() => {
      applyMigrations(state.storage, ownerStoreMigrations, {
        className: "OwnerStore",
      });
      return Promise.resolve();
    });
  }

  initializeOwner(owner: NewOwner, passkey?: NewPasskey): void {
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const existing = storage.sql
        .exec("SELECT 1 FROM profile WHERE id = 1")
        .toArray();
      if (existing.length > 0) return;
      const now = Date.now();
      storage.sql.exec(
        "INSERT INTO profile (id, user_id, display_name, time_zone, created_at) VALUES (1, ?, ?, ?, ?)",
        owner.userId,
        owner.displayName,
        normalizeTimeZone(owner.timeZone),
        now,
      );
      if (passkey) this.insertPasskey(passkey, now);
      this.bumpVersion();
    });
  }

  getProfile(): {
    userId: string;
    displayName: string;
    timeZone: string;
  } | null {
    const row = this.ctx.storage.sql
      .exec<{ user_id: string; display_name: string; time_zone: string }>(
        "SELECT user_id, display_name, time_zone FROM profile WHERE id = 1",
      )
      .toArray()[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      displayName: row.display_name,
      timeZone: row.time_zone,
    };
  }

  // The cookie holds the secret; only the SHA-256 of its 32 raw bytes is stored
  // (documentation/decisions/0027-hand-written-sessions.md).
  async createSession(): Promise<{
    sessionId: string;
    secret: string;
    expiresAt: number;
  }> {
    const sessionId = crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(secretByteLength));
    const secretHash = await hashSecret(bytes);
    const now = Date.now();
    const expiresAt = now + sessionLifetimeMilliseconds;
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      storage.sql.exec(
        "INSERT INTO sessions (id, secret_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)",
        sessionId,
        secretHash,
        now,
        expiresAt,
      );
      this.bumpVersion();
    });
    return { sessionId, secret: encodeBase64Url(bytes), expiresAt };
  }

  async verifySession(sessionId: string, secret: string): Promise<boolean> {
    const bytes = decodeSecret(secret);
    if (bytes === null) return false;
    const row = this.ctx.storage.sql
      .exec<{
        secret_hash: string;
        expires_at: number;
        revoked_at: number | null;
      }>(
        "SELECT secret_hash, expires_at, revoked_at FROM sessions WHERE id = ?",
        sessionId,
      )
      .toArray()[0];
    if (!row) return false;
    const stored = fromHexadecimal(row.secret_hash);
    const given = fromHexadecimal(await hashSecret(bytes));
    const matches =
      stored !== null && given !== null && constantTimeEqual(stored, given);
    return matches && row.revoked_at === null && row.expires_at > Date.now();
  }

  revokeSession(sessionId: string): void {
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const open = storage.sql
        .exec(
          "SELECT 1 FROM sessions WHERE id = ? AND revoked_at IS NULL",
          sessionId,
        )
        .toArray();
      if (open.length === 0) return;
      storage.sql.exec(
        "UPDATE sessions SET revoked_at = ? WHERE id = ?",
        Date.now(),
        sessionId,
      );
      this.bumpVersion();
    });
  }

  /** Development only: the caller passes a constant list, so titles aren't normalized here. */
  seedSampleTasks(titles: readonly string[]): number {
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const now = Date.now();
      const version = this.bumpVersion();
      titles.forEach((title, index) => {
        storage.sql.exec(
          "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, ?)",
          crypto.randomUUID(),
          title,
          now - index * 60_000,
          version,
        );
      });
    });
    return titles.length;
  }

  /** The count of open tasks, capped at 1,000 (documentation/decisions/0015-task-list-contract.md). */
  inboxTotal(): number {
    return this.ctx.storage.sql
      .exec<{ total: number }>(
        "SELECT count(*) AS total FROM (SELECT 1 FROM tasks WHERE status = 'inbox' LIMIT 1000)",
      )
      .one().total;
  }

  /** Newest first, then by id. A cursor that doesn't decode counts as none. */
  listInbox({ cursor, limit }: { cursor: string | null; limit: number }): {
    items: Task[];
    nextCursor: string | null;
    total: number;
  } {
    const pageSize = clampLimit(limit);
    const position = decodeCursor(cursor);
    const columns = "id, title, status, created_at, completed_at, version";
    const rows =
      position === null
        ? this.ctx.storage.sql.exec<TaskRow>(
            `SELECT ${columns} FROM tasks WHERE status = 'inbox' ORDER BY created_at DESC, id ASC LIMIT ?`,
            pageSize + 1,
          )
        : this.ctx.storage.sql.exec<TaskRow>(
            `SELECT ${columns} FROM tasks WHERE status = 'inbox' AND (created_at < ? OR (created_at = ? AND id > ?)) ORDER BY created_at DESC, id ASC LIMIT ?`,
            position.timestamp,
            position.timestamp,
            position.id,
            pageSize + 1,
          );
    const found = rows.toArray();
    const kept = found.slice(0, pageSize);
    const last = kept.at(-1);
    const nextCursor =
      found.length > pageSize && last !== undefined
        ? encodeCursor({ timestamp: last.created_at, id: last.id })
        : null;
    return { items: kept.map(toTask), nextCursor, total: this.inboxTotal() };
  }

  getVersion(): number {
    return this.ctx.storage.sql
      .exec<{ version: number }>("SELECT version FROM metadata WHERE id = 1")
      .one().version;
  }

  private insertPasskey(passkey: NewPasskey, now: number): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO passkeys
        (credential_id, public_key, counter, transports, aaguid, name, created_at, last_used_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      passkey.credentialId,
      passkey.publicKey.slice().buffer,
      passkey.counter,
      JSON.stringify(passkey.transports),
      passkey.aaguid,
      passkey.name,
      now,
      passkey.lastUsedAt,
    );
  }

  // Every write method calls this once, inside its own transactionSync
  // (documentation/decisions/0018-change-versions-before-sync.md).
  private bumpVersion(): number {
    this.ctx.storage.sql.exec(
      "UPDATE metadata SET version = version + 1 WHERE id = 1",
    );
    return this.getVersion();
  }
}
