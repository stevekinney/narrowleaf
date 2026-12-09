type PendingTaskRowProperties = { id: string; title: string };

/**
 * An Inbox row while its capture is in flight: the real row without the click affordance. The
 * board dims it to 0.6, but axe reports a contrast violation at that opacity, so `Saving…` and
 * the disabled box say it is pending instead.
 */
export function PendingTaskRow({ id, title }: PendingTaskRowProperties) {
  return (
    <li className="relative flex items-start gap-3.5 px-4 py-3.5 md:px-5">
      <input
        type="checkbox"
        disabled
        aria-disabled="true"
        id={`task-${id}`}
        aria-describedby={`task-meta-${id}`}
        className="mt-0.5 size-[22px] shrink-0 md:size-5"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <label
          htmlFor={`task-${id}`}
          dir="auto"
          className="task-title text-base leading-[1.45] after:absolute after:inset-0"
        >
          {title}
        </label>
        <span id={`task-meta-${id}`} className="text-sm text-muted-foreground">
          Saving…
        </span>
      </div>
    </li>
  );
}
