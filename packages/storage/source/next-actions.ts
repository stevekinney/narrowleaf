import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import { isUuid } from "@narrowleaf/domain/is-uuid";
import { normalizeTitle } from "@narrowleaf/domain/normalize-title";
import type { Task } from "@narrowleaf/domain/task";
import { clampLimit } from "./task-rows.ts";
import { takeWriteAllowance } from "./write-limit.ts";

type ActionRow = {
  id: string;
  title: string;
  created_at: number;
  completed_at: number | null;
  version: number;
};

const actionColumns = "id, title, created_at, completed_at, version";

/** An action as a `Task`, so the list rows and the completion contract serve both. */
function toActionTask(row: ActionRow): Task {
  return {
    id: row.id,
    title: row.title,
    status: row.completed_at === null ? "inbox" : "done",
    createdAt: row.created_at,
    completedAt: row.completed_at,
    version: row.version,
  };
}

function findAction(sql: SqlStorage, id: string): Task | null {
  const row = sql
    .exec<ActionRow>(
      `SELECT ${actionColumns} FROM next_actions WHERE id = ?`,
      id,
    )
    .toArray()[0];
  return row === undefined ? null : toActionTask(row);
}

/** The action made from this capture, if there is one. */
function findActionForSource(sql: SqlStorage, sourceId: string): Task | null {
  const row = sql
    .exec<ActionRow>(
      `SELECT ${actionColumns} FROM next_actions WHERE source_task_id = ?`,
      sourceId,
    )
    .toArray()[0];
  return row === undefined ? null : toActionTask(row);
}

/** True when an action was made from this capture, so the Inbox no longer holds it. */
export function isLinkedCapture(sql: SqlStorage, taskId: string): boolean {
  return findActionForSource(sql, taskId) !== null;
}

export type ClarifyResult =
  | { action: Task }
  | { fieldErrors: { title: "empty" | "too-long" } }
  | { status: 404; sourceCompleted: boolean }
  | { status: 429; retryAfterSeconds: number };

type Storage = DurableObjectStorage;

type ClarifyInput = { id: string; title: string };

/**
 * Makes the one next action for an open capture. The action takes the capture's id, so a retry
 * finds it and a second submit never makes another; the write limit and the title are checked
 * only for a first write, and a step that returns writes nothing
 * (documentation/decisions/0033-link-next-actions-to-original-captures.md).
 */
export function clarifyCapture(
  storage: Storage,
  { id, title }: ClarifyInput,
  bumpVersion: () => number,
): ClarifyResult {
  if (!isUuid(id)) return { status: 404, sourceCompleted: false };
  const source = storage.sql
    .exec<{ status: string }>("SELECT status FROM tasks WHERE id = ?", id)
    .toArray()[0];
  if (source === undefined) return { status: 404, sourceCompleted: false };
  const existing = findActionForSource(storage.sql, id);
  if (existing !== null) return { action: existing };
  if (source.status !== "inbox") return { status: 404, sourceCompleted: true };
  const normalized = normalizeTitle(title);
  if (!normalized.ok) return { fieldErrors: { title: normalized.error } };
  return storage.transactionSync(() => {
    const now = Date.now();
    const allowance = takeWriteAllowance(storage.sql, now);
    if (!allowance.allowed) {
      return { status: 429, retryAfterSeconds: allowance.retryAfterSeconds };
    }
    const version = bumpVersion();
    storage.sql.exec(
      "INSERT INTO next_actions (id, source_task_id, title, created_at, completed_at, version) VALUES (?, ?, ?, ?, NULL, ?)",
      id,
      id,
      normalized.title,
      now,
      version,
    );
    const action: Task = {
      id,
      title: normalized.title,
      status: "inbox",
      createdAt: now,
      completedAt: null,
      version,
    };
    return { action };
  });
}

export type CompleteActionResult =
  | { task: Task; alreadyDone: boolean }
  | { status: 404 }
  | { status: 429; retryAfterSeconds: number };

/**
 * The same contract as completing a task: the timestamp and version are set once, a repeat
 * answers from the row, and an id that isn't this person's action is a 404.
 */
export function completeAction(
  storage: Storage,
  id: string,
  bumpVersion: () => number,
): CompleteActionResult {
  if (!isUuid(id)) return { status: 404 };
  const existing = findAction(storage.sql, id);
  if (existing === null) return { status: 404 };
  if (existing.status === "done") return { task: existing, alreadyDone: true };
  return storage.transactionSync(() => {
    const now = Date.now();
    const allowance = takeWriteAllowance(storage.sql, now);
    if (!allowance.allowed) {
      return { status: 429, retryAfterSeconds: allowance.retryAfterSeconds };
    }
    const version = bumpVersion();
    storage.sql.exec(
      "UPDATE next_actions SET completed_at = ?, version = ? WHERE id = ?",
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

/** The count of open actions, capped at 1,000 (documentation/decisions/0015-task-list-contract.md). */
export function focusTotal(sql: SqlStorage): number {
  return sql
    .exec<{ total: number }>(
      "SELECT count(*) AS total FROM (SELECT 1 FROM next_actions WHERE completed_at IS NULL LIMIT 1000)",
    )
    .one().total;
}

/** Newest first, then by id: the order of the Inbox. A cursor that doesn't decode counts as none. */
export function listFocusPage(
  sql: SqlStorage,
  { cursor, limit }: { cursor: string | null; limit: number },
): { items: Task[]; nextCursor: string | null; total: number } {
  const pageSize = clampLimit(limit);
  const position = decodeCursor(cursor);
  const rows =
    position === null
      ? sql.exec<ActionRow>(
          `SELECT ${actionColumns} FROM next_actions WHERE completed_at IS NULL ORDER BY created_at DESC, id ASC LIMIT ?`,
          pageSize + 1,
        )
      : sql.exec<ActionRow>(
          `SELECT ${actionColumns} FROM next_actions WHERE completed_at IS NULL AND (created_at < ? OR (created_at = ? AND id > ?)) ORDER BY created_at DESC, id ASC LIMIT ?`,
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
  return {
    items: kept.map(toActionTask),
    nextCursor,
    total: focusTotal(sql),
  };
}
