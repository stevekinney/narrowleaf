import { DurableObject } from "cloudflare:workers";
import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import { isUuid } from "@narrowleaf/domain/is-uuid";
import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import { normalizeTitle } from "@narrowleaf/domain/normalize-title";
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
import { takeWriteAllowance } from "./write-limit.ts";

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

export type StoredPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
};

type PasskeyRow = {
  credential_id: string;
  public_key: ArrayBuffer;
  counter: number;
  transports: string;
  aaguid: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
};

/** The stored column is a JSON array of strings; anything else reads as no transports. */
function parseTransports(text: string): string[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    const strings = parsed.filter(
      (entry): entry is string => typeof entry === "string",
    );
    return strings.length === parsed.length ? strings : [];
  } catch {
    return [];
  }
}

function toStoredPasskey(row: PasskeyRow): StoredPasskey {
  return {
    credentialId: row.credential_id,
    publicKey: new Uint8Array(row.public_key),
    counter: row.counter,
    transports: parseTransports(row.transports),
    aaguid: row.aaguid,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

export type CaptureResult =
  | { task: Task }
  | { fieldErrors: { title: "invalid-id" | "empty" | "too-long" } }
  | { status: 429; retryAfterSeconds: number };

export type CompleteResult =
  | { task: Task; alreadyDone: boolean }
  | { status: 404 }
  | { status: 429; retryAfterSeconds: number };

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

  /** Changes nothing and returns `{ error }` for a name that is empty or too long. */
  renameProfile(
    displayName: string,
  ): { displayName: string } | { error: "empty" | "too-long" } {
    const normalized = normalizeDisplayName(displayName);
    if (!normalized.ok) return { error: normalized.error };
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const updated = storage.sql.exec(
        "UPDATE profile SET display_name = ? WHERE id = 1",
        normalized.displayName,
      );
      if (updated.rowsWritten > 0) this.bumpVersion();
    });
    return { displayName: normalized.displayName };
  }

  /** Throws for a `credential_id` that is already here; the caller checks `getPasskey` first. */
  addPasskey(passkey: NewPasskey): void {
    this.ctx.storage.transactionSync(() => {
      this.insertPasskey(passkey, Date.now());
      this.bumpVersion();
    });
  }

  /** Oldest first. `rowid` breaks the tie when two passkeys were added in the same millisecond. */
  listPasskeys(): {
    credentialId: string;
    name: string;
    createdAt: number;
    lastUsedAt: number | null;
  }[] {
    return this.ctx.storage.sql
      .exec<{
        credential_id: string;
        name: string;
        created_at: number;
        last_used_at: number | null;
      }>(
        "SELECT credential_id, name, created_at, last_used_at FROM passkeys ORDER BY created_at ASC, rowid ASC",
      )
      .toArray()
      .map((row) => ({
        credentialId: row.credential_id,
        name: row.name,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
      }));
  }

  /** The last passkey stays (409), so a person is never left with no way to sign in. */
  removePasskey(
    credentialId: string,
  ): { removed: true } | { status: 404 } | { status: 409 } {
    const storage = this.ctx.storage;
    return storage.transactionSync(() => {
      const total = storage.sql
        .exec<{ total: number }>("SELECT count(*) AS total FROM passkeys")
        .one().total;
      const known =
        storage.sql
          .exec("SELECT 1 FROM passkeys WHERE credential_id = ?", credentialId)
          .toArray().length > 0;
      if (!known) return { status: 404 as const };
      if (total <= 1) return { status: 409 as const };
      storage.sql.exec(
        "DELETE FROM passkeys WHERE credential_id = ?",
        credentialId,
      );
      this.bumpVersion();
      return { removed: true as const };
    });
  }

  getPasskey(credentialId: string): StoredPasskey | null {
    const row = this.ctx.storage.sql
      .exec<PasskeyRow>(
        `SELECT credential_id, public_key, counter, transports, aaguid, name, created_at, last_used_at
          FROM passkeys WHERE credential_id = ?`,
        credentialId,
      )
      .toArray()[0];
    return row ? toStoredPasskey(row) : null;
  }

  /**
   * A write like any other, so it bumps the version; an unknown id changes nothing. The counter only
   * moves up: two overlapping sign-ins can finish out of order, and the older one must not lower it.
   */
  recordPasskeyUse(credentialId: string, counter: number): void {
    const storage = this.ctx.storage;
    storage.transactionSync(() => {
      const updated = storage.sql.exec(
        "UPDATE passkeys SET counter = max(counter, ?), last_used_at = ? WHERE credential_id = ?",
        counter,
        Date.now(),
        credentialId,
      );
      if (updated.rowsWritten > 0) this.bumpVersion();
    });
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

  /**
   * Checks run in this order, and a step that returns writes nothing
   * (documentation/steel-thread-contract.md, "Capturing"). A repeated id returns the task already
   * stored, so a retry never duplicates and never overwrites the title.
   */
  captureToInbox(id: string, title: string): CaptureResult {
    if (!isUuid(id)) return { fieldErrors: { title: "invalid-id" } };
    const normalized = normalizeTitle(title);
    if (!normalized.ok) return { fieldErrors: { title: normalized.error } };
    const storage = this.ctx.storage;
    const existing = this.findTask(id);
    if (existing !== null) return { task: existing };
    return storage.transactionSync(() => {
      const allowance = takeWriteAllowance(storage.sql, Date.now());
      if (!allowance.allowed) {
        return { status: 429, retryAfterSeconds: allowance.retryAfterSeconds };
      }
      const now = Date.now();
      const version = this.bumpVersion();
      storage.sql.exec(
        "INSERT INTO tasks (id, title, status, created_at, completed_at, version) VALUES (?, ?, 'inbox', ?, NULL, ?) ON CONFLICT(id) DO NOTHING",
        id,
        normalized.title,
        now,
        version,
      );
      const task: Task = {
        id,
        title: normalized.title,
        status: "inbox",
        createdAt: now,
        completedAt: null,
        version,
      };
      return { task };
    });
  }

  /**
   * Checks run in this order, and a step that returns writes nothing
   * (documentation/steel-thread-contract.md, "Marking done"). A task that is already done answers
   * from the row, so a retry at the write limit still finds it done. Someone else's id is a 404
   * because this object holds only this person's tasks.
   */
  completeTask(id: string): CompleteResult {
    if (!isUuid(id)) return { status: 404 };
    const existing = this.findTask(id);
    if (existing === null) return { status: 404 };
    if (existing.status === "done")
      return { task: existing, alreadyDone: true };
    const storage = this.ctx.storage;
    return storage.transactionSync(() => {
      const allowance = takeWriteAllowance(storage.sql, Date.now());
      if (!allowance.allowed) {
        return { status: 429, retryAfterSeconds: allowance.retryAfterSeconds };
      }
      const now = Date.now();
      const version = this.bumpVersion();
      storage.sql.exec(
        "UPDATE tasks SET status = 'done', completed_at = ?, version = ? WHERE id = ?",
        now,
        version,
        id,
      );
      const task: Task = {
        ...existing,
        status: "done",
        completedAt: now,
        version,
      };
      return { task, alreadyDone: false };
    });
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

  private findTask(id: string): Task | null {
    const row = this.ctx.storage.sql
      .exec<TaskRow>(
        "SELECT id, title, status, created_at, completed_at, version FROM tasks WHERE id = ?",
        id,
      )
      .toArray()[0];
    return row === undefined ? null : toTask(row);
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
