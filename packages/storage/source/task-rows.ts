import type { Task, TaskStatus } from "@narrowleaf/domain/task";

const defaultListLimit = 20;
const maximumListLimit = 100;

export type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  created_at: number;
  completed_at: number | null;
  version: number;
};

export const taskColumns =
  "id, title, status, created_at, completed_at, version";

export function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    version: row.version,
  };
}

/** One to 100; a limit that isn't a finite number is 20. */
export function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return defaultListLimit;
  return Math.min(maximumListLimit, Math.max(1, Math.trunc(limit)));
}

/**
 * An open capture that nothing has been made from. Linked captures stay in `tasks` for history but
 * leave the Inbox (documentation/decisions/0033-link-next-actions-to-original-captures.md).
 */
export const unlinkedInboxCondition =
  "status = 'inbox' AND NOT EXISTS (SELECT 1 FROM next_actions WHERE next_actions.source_task_id = tasks.id)";
