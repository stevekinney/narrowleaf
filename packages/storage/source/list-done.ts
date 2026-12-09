import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import type { DoneItem } from "@narrowleaf/domain/task";
import { clampLimit, type TaskRow } from "./task-rows.ts";

type DoneRow = TaskRow & { original_title: string | null };

// Completed tasks and completed next actions as one set, so they share one keyset order. An
// action's id is its capture's id, and a capture with an action is never completed as a task, so
// no two rows share an id (documentation/decisions/0033-link-next-actions-to-original-captures.md).
const doneItems = `
  SELECT id, title, status, created_at, completed_at, version, NULL AS original_title
    FROM tasks WHERE status = 'done'
  UNION ALL
  SELECT a.id, a.title, 'done', a.created_at, a.completed_at, a.version, t.title
    FROM next_actions a JOIN tasks t ON t.id = a.source_task_id
    WHERE a.completed_at IS NOT NULL`;

/** The count of done tasks and actions together, capped at 1,000 (documentation/decisions/0015-task-list-contract.md). */
export function doneTotal(sql: SqlStorage): number {
  return sql
    .exec<{ total: number }>(
      `SELECT count(*) AS total FROM (
        SELECT 1 FROM tasks WHERE status = 'done'
        UNION ALL
        SELECT 1 FROM next_actions WHERE completed_at IS NOT NULL
        LIMIT 1000)`,
    )
    .one().total;
}

function toDoneItem(row: DoneRow): DoneItem {
  const item: DoneItem = {
    id: row.id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    version: row.version,
  };
  return row.original_title === null
    ? item
    : { ...item, originalTitle: row.original_title };
}

/**
 * Newest completion first, then by id, in keyset pages. A cursor that doesn't decode counts as
 * none. It only reads, so it never bumps the change version.
 */
export function listDonePage(
  sql: SqlStorage,
  { cursor, limit }: { cursor: string | null; limit: number },
): { items: DoneItem[]; nextCursor: string | null; total: number } {
  const pageSize = clampLimit(limit);
  const position = decodeCursor(cursor);
  const rows =
    position === null
      ? sql.exec<DoneRow>(
          `SELECT * FROM (${doneItems}) ORDER BY completed_at DESC, id ASC LIMIT ?`,
          pageSize + 1,
        )
      : sql.exec<DoneRow>(
          `SELECT * FROM (${doneItems}) WHERE completed_at < ? OR (completed_at = ? AND id > ?) ORDER BY completed_at DESC, id ASC LIMIT ?`,
          position.timestamp,
          position.timestamp,
          position.id,
          pageSize + 1,
        );
  const found = rows.toArray();
  const kept = found.slice(0, pageSize);
  const last = kept.at(-1);
  const lastCompletedAt = last?.completed_at ?? null;
  const nextCursor =
    found.length > pageSize && last !== undefined && lastCompletedAt !== null
      ? encodeCursor({ timestamp: lastCompletedAt, id: last.id })
      : null;
  return { items: kept.map(toDoneItem), nextCursor, total: doneTotal(sql) };
}
