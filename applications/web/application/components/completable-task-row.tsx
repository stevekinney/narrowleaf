import { cn } from "@narrowleaf/components/class-names";
import { formatTaskTime } from "@narrowleaf/domain/format-task-time";
import type { Task } from "@narrowleaf/domain/task";
import type { RefObject } from "react";
import { Link } from "react-router";
import { useCompleteTask } from "../library/use-complete-task.ts";

/** Inbox rows are captures, with a way to clarify them; Focus rows are authored next actions. */
type RowList = "inbox" | "focus";

type CompletableTaskRowProperties = {
  list: RowList;
  task: Task;
  now: number;
  timeZone: string;
  /** Draws the divider above the row. */
  divided: boolean;
  /** Offline, signed out, or a capture in flight: the box can't be used right now. */
  disabled: boolean;
};

const metaLabels = { inbox: "Captured", focus: "Added" } as const;

/** Only a stored capture that is neither saving nor failed offers it. */
function canClarify(
  list: RowList,
  row: { pending: boolean; failed: boolean },
): boolean {
  return list === "inbox" && !row.pending && !row.failed;
}

/** Sits above the label's full-row box, so the row's click target doesn't swallow it. */
function ClarifyLink({ task }: { task: Task }) {
  return (
    <Link
      to={`/inbox/${task.id}/clarify`}
      aria-label={`Clarify ${task.title}`}
      className="relative z-10 inline-flex min-h-11 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium md:min-h-8"
    >
      Clarify
    </Link>
  );
}

type TaskFailureProperties = {
  disabled: boolean;
  retry: () => void;
  retryReference: RefObject<HTMLButtonElement | null>;
};

/** What a row says when its save failed, with the one control that tries it again. */
function TaskFailure({
  disabled,
  retry,
  retryReference,
}: TaskFailureProperties) {
  return (
    <div
      role="alert"
      className="mt-2.5 ml-9 flex basis-full flex-wrap items-center gap-x-3 gap-y-2 md:ml-[34px]"
    >
      <span className="text-sm text-destructive">
        {"Couldn't mark this done. Nothing changed."}
      </span>
      <button
        type="button"
        ref={retryReference}
        aria-disabled={disabled ? "true" : undefined}
        onClick={() => {
          if (!disabled) retry();
        }}
        className="relative z-10 min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-medium md:min-h-8"
      >
        Try again
      </button>
    </div>
  );
}

/**
 * One Inbox or Focus row. The label's `after` box covers the whole row, so the row is the touch target.
 * The box is a plain checkbox with a name, so a form without JavaScript submits the ticked ones;
 * with JavaScript, ticking it saves that one task through its own fetcher.
 */
export function CompletableTaskRow({
  list,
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
            : `${metaLabels[list]} ${formatTaskTime(task.createdAt, now, timeZone)}`}
        </span>
      </div>
      {canClarify(list, row) && <ClarifyLink task={task} />}
      {row.failed && (
        <TaskFailure
          disabled={disabled}
          retry={row.retry}
          retryReference={row.retryReference}
        />
      )}
    </li>
  );
}
