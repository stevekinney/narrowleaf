import { cn } from "@narrowleaf/components/class-names";
import { formatTaskTime } from "@narrowleaf/domain/format-task-time";
import type { Task } from "@narrowleaf/domain/task";

type InboxTaskListProperties = {
  tasks: Task[];
  now: number;
  timeZone: string;
  busy: boolean;
};

/**
 * One bordered list, not a card per row. The label's `after` box covers the whole row, so the
 * row is the touch target: a tap anywhere on it toggles the box, with or without JavaScript.
 */
export function InboxTaskList({
  tasks,
  now,
  timeZone,
  busy,
}: InboxTaskListProperties) {
  return (
    <ul
      aria-label="Inbox tasks"
      aria-busy={busy ? "true" : undefined}
      className={cn(
        "rounded-xl border bg-card py-1 text-card-foreground",
        busy && "opacity-60",
      )}
    >
      {tasks.map((task, index) => (
        <li
          key={task.id}
          className={cn(
            "relative flex items-start gap-3.5 px-4 py-3.5 md:px-5",
            index > 0 && "border-t",
          )}
        >
          <input
            type="checkbox"
            id={`task-${task.id}`}
            aria-describedby={`task-meta-${task.id}`}
            className="mt-0.5 size-[22px] shrink-0 md:size-5"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <label
              htmlFor={`task-${task.id}`}
              dir="auto"
              className="task-title cursor-pointer text-base leading-[1.45] after:absolute after:inset-0"
            >
              {task.title}
            </label>
            <span
              id={`task-meta-${task.id}`}
              className="text-sm text-muted-foreground"
            >
              {`Captured ${formatTaskTime(task.createdAt, now, timeZone)}`}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
