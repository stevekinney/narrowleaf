import { Button } from "@narrowleaf/components/button";
import { cn } from "@narrowleaf/components/class-names";
import type { Task } from "@narrowleaf/domain/task";
import type { PendingCaptureValue } from "../library/capture/pending-capture.ts";
import { taskListSlot } from "../library/live-inbox.ts";
import { CompletableTaskRow } from "./completable-task-row.tsx";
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
 * One bordered list, not a card per row, inside the form that completes tasks without JavaScript.
 * The label's `after` box covers the whole row, so the row is the touch target.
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
    <form method="post" className="flex flex-col gap-3">
      <input type="hidden" name="intent" value="complete" />
      <ul
        data-slot={taskListSlot}
        aria-label="Inbox tasks"
        aria-busy={busy ? "true" : undefined}
        className={cn(
          "rounded-xl border bg-card py-1 text-card-foreground",
          busy && "opacity-60",
        )}
      >
        <PendingCapture capture={capture} />
        {tasks.map((task, index) => (
          <CompletableTaskRow
            key={task.id}
            list="inbox"
            task={task}
            now={now}
            timeZone={timeZone}
            divided={index > 0 || capture !== null}
            disabled={checkboxesDisabled}
          />
        ))}
      </ul>
      <noscript>
        <Button type="submit" className="h-11 self-start px-5 font-medium">
          Mark checked tasks done
        </Button>
      </noscript>
    </form>
  );
}
