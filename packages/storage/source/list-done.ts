import { decodeCursor, encodeCursor } from "@narrowleaf/domain/cursor";
import type { Task } from "@narrowleaf/domain/task";
import { clampLimit, taskColumns, toTask, type TaskRow } from "./task-rows.ts";

/** The count of done tasks, capped at 1,000 (documentation/decisions/0015-task-list-contract.md). */
export function doneTotal(sql: SqlStorage): number {
  return sql
    .exec<{ total: number }>(
      "SELECT count(*) AS total FROM (SELECT 1 FROM tasks WHERE status = 'done' LIMIT 1000)",
    )
    .one().total;
}

/**
 * Newest completion first, then by id, in keyset pages. A cursor that doesn't decode counts as
 * none. It only reads, so it never bumps the change version.
 */
export function listDonePage(
  sql: SqlStorage,
  { cursor, limit }: { cursor: string | null; limit: number },
): { items: Task[]; nextCursor: string | null; total: number } {
  const pageSize = clampLimit(limit);
  const position = decodeCursor(cursor);
  const rows =
    position === null
      ? sql.exec<TaskRow>(
          `SELECT ${taskColumns} FROM tasks WHERE status = 'done' ORDER BY completed_at DESC, id ASC LIMIT ?`,
          pageSize + 1,
        )
      : sql.exec<TaskRow>(
          `SELECT ${taskColumns} FROM tasks WHERE status = 'done' AND (completed_at < ? OR (completed_at = ? AND id > ?)) ORDER BY completed_at DESC, id ASC LIMIT ?`,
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
  return { items: kept.map(toTask), nextCursor, total: doneTotal(sql) };
}
