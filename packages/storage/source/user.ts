import { DurableObject } from "cloudflare:workers";
import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import { isUuid } from "@narrowleaf/domain/is-uuid";
import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import { normalizeTitle } from "@narrowleaf/domain/normalize-title";
import type { DoneItem, Task } from "@narrowleaf/domain/task";
import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import type { McpScope } from "@narrowleaf/domain/mcp-scopes";
import { listDonePage } from "./list-done.ts";
import {
  closeSessionSockets,
  finishSocketClose,
  publishInboxVersion,
  registerInboxSocket,
} from "./inbox-updates.ts";
import {
  consumePending,
  createPending,
  findGrant,
  insertGrant,
  isLinkedAndActive,
  linkProviderGrant,
  listActiveGrants,
  peekPending,
  refuseGrant,
  revokeGrant,
  type GrantRefusal,
  type LinkResult,
  type McpGrant,
} from "./mcp-grants.ts";
import { applyMigrations } from "./migrations.ts";
import {
  clarifyCapture,
  completeAction,
  isLinkedCapture,
  listFocusPage,
  type ClarifyResult,
} from "./next-actions.ts";
import {
  toStoredPasskey,
  type NewPasskey,
  type PasskeyRow,
  type StoredPasskey,
} from "./passkeys.ts";
import { userMigrations } from "./user-migrations.ts";
import {
  constantTimeEqual,
  decodeSecret,
  encodeBase64Url,
  fromHexadecimal,
  hashSecret,
  secretByteLength,
} from "./session-secret.ts";
import {
  clampLimit,
  taskColumns,
  toTask,
  unlinkedInboxCondition,
  type TaskRow,
} from "./task-rows.ts";
import { takeWriteAllowance } from "./write-limit.ts";

const sessionLifetimeMilliseconds = 2_592_000_000;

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
export class User extends DurableObject<unknown> {
  constructor(state: DurableObjectState, environment: unknown) {
    super(state, environment);
    void state.blockConcurrencyWhile(() => {
      applyMigrations(state.storage, userMigrations, {
        className: "User",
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
    // After the commit, in the same synchronous step: sockets this session registered close now.
    closeSessionSockets(this.ctx, sessionId);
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
    // A capture with an action is finished through the action, never as an Inbox task.
    if (isLinkedCapture(this.ctx.storage.sql, id)) return { status: 404 };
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

  /** The capture to clarify: open, with nothing made from it yet. Anything else is `null`. */
  findOpenCapture(id: string): Task | null {
    if (!isUuid(id)) return null;
    const row = this.ctx.storage.sql
      .exec<TaskRow>(
        `SELECT ${taskColumns} FROM tasks WHERE id = ? AND ${unlinkedInboxCondition}`,
        id,
      )
      .toArray()[0];
    return row === undefined ? null : toTask(row);
  }

  /**
   * Links one next action to an open capture in one write that bumps the version once. A repeat
   * returns the action already made (documentation/decisions/0033-link-next-actions-to-original-captures.md).
   */
  clarifyCapture(id: string, title: string): ClarifyResult {
    return clarifyCapture(this.ctx.storage, { id, title }, () =>
      this.bumpVersion(),
    );
  }

  /** Completes an authored next action; the contract is `completeTask`'s. */
  completeNextAction(id: string): CompleteResult {
    return completeAction(this.ctx.storage, id, () => this.bumpVersion());
  }

  /** Open next actions, newest first, then by id. */
  listFocus(options: { cursor: string | null; limit: number }): {
    items: Task[];
    nextCursor: string | null;
    total: number;
  } {
    return listFocusPage(this.ctx.storage.sql, options);
  }

  /** The count of open tasks, capped at 1,000 (documentation/decisions/0015-task-list-contract.md). */
  inboxTotal(): number {
    return this.ctx.storage.sql
      .exec<{ total: number }>(
        `SELECT count(*) AS total FROM (SELECT 1 FROM tasks WHERE ${unlinkedInboxCondition} LIMIT 1000)`,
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
    const rows =
      position === null
        ? this.ctx.storage.sql.exec<TaskRow>(
            `SELECT ${taskColumns} FROM tasks WHERE ${unlinkedInboxCondition} ORDER BY created_at DESC, id ASC LIMIT ?`,
            pageSize + 1,
          )
        : this.ctx.storage.sql.exec<TaskRow>(
            `SELECT ${taskColumns} FROM tasks WHERE ${unlinkedInboxCondition} AND (created_at < ? OR (created_at = ? AND id > ?)) ORDER BY created_at DESC, id ASC LIMIT ?`,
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

  /** `inboxTotal` and the version it was read at, in one synchronous step. */
  inboxSummary(): { total: number; version: number } {
    return { total: this.inboxTotal(), version: this.getVersion() };
  }

  /**
   * `listInbox` and the version it was read at, in one synchronous step, so the version is exactly
   * the state the page shows (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md).
   */
  inboxPage(options: { cursor: string | null; limit: number }): {
    items: Task[];
    nextCursor: string | null;
    total: number;
    version: number;
  } {
    return { ...this.listInbox(options), version: this.getVersion() };
  }

  /** Newest completion first, then by id (documentation/decisions/0015-task-list-contract.md). */
  listDone(options: { cursor: string | null; limit: number }): {
    items: DoneItem[];
    nextCursor: string | null;
    total: number;
  } {
    return listDonePage(this.ctx.storage.sql, options);
  }

  createPendingConsent(input: {
    authorizationUrl: string;
    bindingHash: string;
  }) {
    return this.inTransaction((sql, bump) =>
      createPending(sql, bump, { ...input, now: Date.now() }),
    );
  }

  /** The live consent for this reference and browser; nothing changes. */
  peekPendingConsent(reference: string, bindingHash: string) {
    const now = Date.now();
    return peekPending(this.ctx.storage.sql, { reference, bindingHash, now });
  }

  /** Uses the consent up, so a repeat finds none (a denial does this). */
  consumePendingConsent(reference: string, bindingHash: string) {
    return this.inTransaction((sql, bump) =>
      consumePending(sql, bump, { reference, bindingHash, now: Date.now() }),
    );
  }

  /** Uses the consent up and makes the grant in one step, so a consumed reference never grants. */
  approvePendingConsent(
    reference: string,
    bindingHash: string,
    grant: { clientName: string; scopes: McpScope[] },
  ): { authorizationUrl: string; grantId: string } | null {
    if (grant.scopes.length === 0) return null; // A grant needs a scope; the reference stays live.
    return this.inTransaction((sql, bump) => {
      const now = Date.now();
      const found = consumePending(sql, bump, { reference, bindingHash, now });
      if (found === null) return null;
      const grantId = insertGrant(sql, { ...grant, now });
      return { authorizationUrl: found.authorizationUrl, grantId };
    });
  }

  /** Approvals that haven't been disconnected, newest first. */
  listMcpGrants(): McpGrant[] {
    return listActiveGrants(this.ctx.storage.sql);
  }

  getMcpGrant(id: string) {
    return findGrant(this.ctx.storage.sql, id);
  }

  /** Owner-scoped and repeatable: unknown is `null`, and a second revoke changes nothing. */
  revokeMcpGrant(id: string) {
    return this.inTransaction((sql, bump) =>
      revokeGrant(sql, bump, { id, now: Date.now() }),
    );
  }

  linkMcpProviderGrant(id: string, providerGrantId: string): LinkResult {
    return this.inTransaction((sql, bump) =>
      linkProviderGrant(sql, bump, { id, providerGrantId }),
    );
  }

  isMcpGrantLinked(id: string, providerGrantId: string): boolean {
    return isLinkedAndActive(this.ctx.storage.sql, { id, providerGrantId });
  }

  /** The grant check and the read share this one synchronous call. */
  listInboxForGrant(
    grantId: string,
    options: { cursor: string | null; limit: number },
  ) {
    const refusal = refuseGrant(this.ctx.storage.sql, grantId, "mcp:read");
    return refusal ?? this.listInbox(options);
  }

  /** The grant check and the capture share this one synchronous call, and a refusal writes nothing. */
  captureForGrant(
    grantId: string,
    id: string,
    title: string,
  ): CaptureResult | GrantRefusal {
    const refusal = refuseGrant(this.ctx.storage.sql, grantId, "mcp:capture");
    return refusal ?? this.captureAndPublish(id, title);
  }

  /**
   * `fetch` is only the Inbox update socket, and only the Worker reaches it, after it verified the
   * browser's session. The object checks that session again as it registers the socket
   * (documentation/decisions/0036-refresh-the-open-inbox-after-remote-capture.md).
   */
  override fetch(request: Request): Response {
    return registerInboxSocket(this.ctx, request, () => this.getVersion());
  }

  /** Sends the current version to every open Inbox socket; returns how many it reached. */
  publishInboxVersion(): number {
    return publishInboxVersion(this.ctx, this.getVersion());
  }

  /**
   * `captureToInbox` that then tells open Inboxes, and only when the capture wrote: a repeated id,
   * a rejected title and a write at the limit leave the version alone and send nothing. Remote
   * (MCP) capture calls this after it has checked the grant, never before.
   */
  captureAndPublish(id: string, title: string): CaptureResult {
    const before = this.getVersion();
    const result = this.captureToInbox(id, title);
    if (this.getVersion() > before) this.publishInboxVersion();
    return result;
  }

  override webSocketMessage(): void {
    // The sockets only listen.
  }

  override webSocketClose(socket: WebSocket, code: number): void {
    finishSocketClose(socket, code);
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

  private inTransaction<Result>(
    work: (sql: SqlStorage, bump: () => number) => Result,
  ): Result {
    const storage = this.ctx.storage;
    return storage.transactionSync(() =>
      work(storage.sql, () => this.bumpVersion()),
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
