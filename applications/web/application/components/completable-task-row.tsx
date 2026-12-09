import { cn } from "@narrowleaf/components/class-names";
import { formatTaskTime } from "@narrowleaf/domain/format-task-time";
import type { Task } from "@narrowleaf/domain/task";
import { useCompleteTask } from "../library/use-complete-task.ts";

type CompletableTaskRowProperties = {
  task: Task;
  now: number;
  timeZone: string;
  /** Draws the divider above the row. */
  divided: boolean;
  /** Offline, signed out, or a capture in flight: the box can't be used right now. */
  disabled: boolean;
};

/**
 * One Inbox row. The label's `after` box covers the whole row, so the row is the touch target.
 * The box is a plain checkbox with a name, so a form without JavaScript submits the ticked ones;
 * with JavaScript, ticking it saves that one task through its own fetcher.
 */
export function CompletableTaskRow({
  task,
  now,
  timeZone,
  divided,
  disabled,
}: CompletableTaskRowProperties) {
  const row = useCompleteTask({ id: task.id, title: task.title });
  if (row.hidden) return null;
  const locked = disabled || row.pending;
  return (
    <li
      className={cn(
        "relative flex flex-wrap items-start gap-3.5 px-4 py-3.5 md:px-5",
        divided && "border-t",
        row.failed && "bg-destructive/12",
      )}
    >
      <input
        type="checkbox"
        name="id"
        value={task.id}
        // A native `disabled` would drop focus from a row that is saving, so only a row that
        // isn't saving gets it.
        disabled={disabled && !row.pending}
        aria-disabled={locked ? "true" : undefined}
        checked={row.checked}
        onChange={() => {
          if (!locked) row.submit();
        }}
        ref={row.checkboxReference}
        id={`task-${task.id}`}
        aria-describedby={`task-meta-${task.id}`}
        className="mt-0.5 size-[22px] shrink-0 md:size-5"
      />
      <div className="flex min-w-0 flex-1 basis-0 flex-col gap-0.5">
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
          {row.pending
            ? "Saving…"
            : `Captured ${formatTaskTime(task.createdAt, now, timeZone)}`}
        </span>
      </div>
      {row.failed && (
        <div
          role="alert"
          className="mt-2.5 ml-9 flex basis-full flex-wrap items-center gap-x-3 gap-y-2 md:ml-[34px]"
        >
          <span className="text-sm text-destructive">
            {"Couldn't mark this done. Nothing changed."}
          </span>
          <button
            type="button"
            ref={row.retryReference}
            aria-disabled={disabled ? "true" : undefined}
            onClick={() => {
              if (!disabled) row.retry();
            }}
            className="relative z-10 min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-medium md:min-h-8"
          >
            Try again
          </button>
        </div>
      )}
    </li>
  );
}
