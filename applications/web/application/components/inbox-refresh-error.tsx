import { Button } from "@narrowleaf/components/button";
import CircleAlert from "lucide-react/icons/circle-alert";

type InboxRefreshErrorProperties = { onRetry: () => void };

/**
 * Shown when the Inbox couldn't be brought up to date, after the two automatic tries. The list,
 * the draft and focus stay where they are; the status region announces the message, so this
 * isn't a live region itself.
 */
export function InboxRefreshError({ onRetry }: InboxRefreshErrorProperties) {
  return (
    <div
      data-slot="inbox-refresh-error"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-warning bg-warning/12 px-4 py-2"
    >
      <p className="flex items-center gap-2.5 text-[0.9375rem]">
        <CircleAlert
          aria-hidden="true"
          className="size-5 shrink-0 text-warning"
        />
        Couldn’t update Inbox.
      </p>
      <Button type="button" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
