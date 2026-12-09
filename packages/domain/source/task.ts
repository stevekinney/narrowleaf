export type TaskStatus = "inbox" | "done";

export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  createdAt: number;
  completedAt: number | null;
  version: number;
};

/**
 * A row on the Done list: a completed task, or a completed next action. An action's `originalTitle`
 * is the wording of the capture it came from, and no other row has one
 * (documentation/decisions/0033-link-next-actions-to-original-captures.md).
 */
export type DoneItem = Task & { originalTitle?: string };
