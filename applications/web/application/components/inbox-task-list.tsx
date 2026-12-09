import { cn } from "@narrowleaf/components/class-names";
import { formatTaskTime } from "@narrowleaf/domain/format-task-time";
import type { Task } from "@narrowleaf/domain/task";
import type { PendingCaptureValue } from "../library/capture/pending-capture.ts";
import { PendingCapture } from "./pending-capture.tsx";

type InboxTaskListProperties = {
  tasks: Task[];
  now: number;
  timeZone: string;
  busy: boolean;
  /** The capture in flight, shown as the first row. */
  capture: PendingCaptureValue | null;
  /** True from the moment a capture is sent until the list has its real row. */
  checkboxesDisabled: boolean;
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
  capture,
  checkboxesDisabled,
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
      <PendingCapture capture={capture} />
      {tasks.map((task, index) => (
        <li
          key={task.id}
          className={cn(
            "relative flex items-start gap-3.5 px-4 py-3.5 md:px-5",
            (index > 0 || capture !== null) && "border-t",
          )}
        >
          <input
            type="checkbox"
            disabled={checkboxesDisabled}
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
