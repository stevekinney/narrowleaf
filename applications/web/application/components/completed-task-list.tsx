import { cn } from "@narrowleaf/components/class-names";
import type { DayGroup } from "@narrowleaf/domain/group-by-day";
import Check from "lucide-react/icons/check";

type CompletedTaskListProperties = {
  groups: DayGroup[];
  /** True while a navigation has been slow for 300 ms. */
  busy: boolean;
};

/**
 * One bordered list per day, not a card per row. The wrapper carries the slow state, and the Done
 * page's empty state doesn't render it.
 */
export function CompletedTaskList({
  groups,
  busy,
}: CompletedTaskListProperties) {
  return (
    <div
      data-slot="completed-task-list"
      aria-busy={busy ? "true" : undefined}
      className={cn("flex flex-col gap-5 md:gap-6", busy && "cursor-progress")}
    >
      {groups.map((group, index) => (
        <section
          key={`${String(index)}-${group.label}`}
          aria-labelledby={`done-group-${String(index)}`}
          className="flex flex-col gap-2"
        >
          <h2
            id={`done-group-${String(index)}`}
            className="text-[0.8333rem] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
          >
            {group.label}
          </h2>
          <ul
            aria-label="Completed tasks"
            className="rounded-xl border bg-card py-1 text-card-foreground"
          >
            {group.items.map(({ task, meta }, position) => (
              <li
                key={task.id}
                className={cn(
                  "relative flex items-start gap-3.5 px-4 py-3.5 md:px-5",
                  position > 0 && "border-t",
                )}
              >
                <span
                  role="img"
                  aria-label="Completed"
                  className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground"
                >
                  <Check aria-hidden="true" className="size-3" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    dir="auto"
                    className="task-title text-base leading-[1.45] text-muted-foreground"
                  >
                    {task.title}
                  </span>
                  <span className="text-sm text-muted-foreground">{meta}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
