import { Button, buttonVariants } from "@narrowleaf/components/button";
import { cn } from "@narrowleaf/components/class-names";
import { Link } from "react-router";
import { useClarifyForm } from "../library/use-clarify-form.ts";

type ClarifyFormProperties = { originalTitle: string };

const retryClassName =
  "relative z-10 min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-medium md:min-h-8";

/**
 * The next-action field, `Save next action` and `Cancel`. It is a plain form post without
 * JavaScript, and a fetcher with it: either way a failed save puts the wording back and offers
 * `Try again` (documentation/decisions/0035-preserve-clarify-drafts-and-structure-mcp-errors.md).
 */
export function ClarifyForm({ originalTitle }: ClarifyFormProperties) {
  const form = useClarifyForm();
  const { fetcher, message } = form;
  return (
    <fetcher.Form
      method="post"
      onSubmit={form.onSubmit}
      className="flex flex-col gap-5"
    >
      <section className="flex flex-col gap-1">
        <h2 className="sr-only">Original wording</h2>
        <p
          dir="auto"
          className="task-title rounded-lg bg-muted px-4 py-3 text-base leading-[1.45]"
        >
          {originalTitle}
        </p>
      </section>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="next-action" className="text-sm font-medium">
          Next action
        </label>
        <input
          id="next-action"
          name="title"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          dir="auto"
          autoFocus={form.needsAttention}
          aria-describedby="clarify-error"
          aria-invalid={message !== null}
          ref={form.inputReference}
          value={form.text}
          onChange={form.onChange}
          className={cn(
            "h-11 min-w-0 rounded-lg border border-input bg-background px-3 text-ellipsis",
            message !== null && "border-destructive",
          )}
        />
        <p
          id="clarify-error"
          role={message === null ? undefined : "alert"}
          className="min-h-5 text-[0.8333rem] text-destructive"
        >
          {message}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={form.held}
          className="h-11 px-5 font-medium"
        >
          {form.pending ? "Saving…" : "Save next action"}
        </Button>
        {form.failed && !form.pending && (
          <button type="submit" disabled={form.held} className={retryClassName}>
            Try again
          </button>
        )}
        <Link
          to="/inbox"
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          Cancel
        </Link>
      </div>
    </fetcher.Form>
  );
}
