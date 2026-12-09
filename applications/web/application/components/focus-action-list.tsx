import { Button } from "@narrowleaf/components/button";
import { cn } from "@narrowleaf/components/class-names";
import type { Task } from "@narrowleaf/domain/task";
import { CompletableTaskRow } from "./completable-task-row.tsx";

type FocusActionListProperties = {
  actions: Task[];
  now: number;
  timeZone: string;
  busy: boolean;
  /** Offline or signed out: the boxes can't be used right now. */
  checkboxesDisabled: boolean;
};

/**
 * One bordered list, inside the form that completes actions without JavaScript. It is the
 * Inbox's list with next actions in place of captures.
 */
export function FocusActionList({
  actions,
  now,
  timeZone,
  busy,
  checkboxesDisabled,
}: FocusActionListProperties) {
  return (
    <form method="post" className="flex flex-col gap-3">
      <input type="hidden" name="intent" value="complete" />
      <ul
        aria-label="Next actions"
        aria-busy={busy ? "true" : undefined}
        className={cn(
          "rounded-xl border bg-card py-1 text-card-foreground",
          busy && "opacity-60",
        )}
      >
        {actions.map((action, index) => (
          <CompletableTaskRow
            key={action.id}
            list="focus"
            task={action}
            now={now}
            timeZone={timeZone}
            divided={index > 0}
            disabled={checkboxesDisabled}
          />
        ))}
      </ul>
      <noscript>
        <Button type="submit" className="h-11 self-start px-5 font-medium">
          Mark checked actions done
        </Button>
      </noscript>
    </form>
  );
}
