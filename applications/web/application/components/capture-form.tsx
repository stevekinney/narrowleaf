import { Button } from "@narrowleaf/components/button";
import { cn } from "@narrowleaf/components/class-names";
import { useCaptureForm } from "../library/use-capture-form.ts";

type CaptureFormProperties = {
  captureId: string;
  onLaterPage: boolean;
  ownerId: string;
};

/**
 * The Inbox's capture field. It works without JavaScript as a plain POST, and `data-hydrated`
 * appears once the page's scripts have run, so tests and the server HTML can tell the two apart.
 */
export function CaptureForm(properties: CaptureFormProperties) {
  const form = useCaptureForm(properties);
  const { fetcher, pending, invalid } = form;
  return (
    <fetcher.Form
      method="post"
      action="/inbox"
      data-slot="capture-form"
      data-hydrated={form.hydrated ? "true" : undefined}
      onSubmit={form.onSubmit}
      className="flex flex-col gap-1.5"
    >
      <input type="hidden" name="intent" value="capture" />
      <input type="hidden" name="id" value={form.captureId} />
      <label htmlFor="capture" className="sr-only">
        Capture a task
      </label>
      <div
        className={cn(
          "flex items-center gap-1 rounded-lg border border-input bg-background p-1 focus-within:ring-2 focus-within:ring-ring",
          invalid && "border-destructive",
        )}
      >
        <input
          id="capture"
          name="title"
          type="text"
          required
          autoComplete="off"
          enterKeyHint="done"
          placeholder="What's on your mind?"
          dir="auto"
          autoFocus={form.autoFocus}
          aria-describedby="capture-error"
          aria-invalid={invalid}
          ref={form.inputRef}
          value={form.text}
          onChange={form.onChange}
          className="h-11 min-w-0 flex-1 bg-transparent px-3 text-ellipsis outline-none"
        />
        <Button
          type="submit"
          disabled={pending || form.blocked}
          className="h-11 shrink-0 rounded-[calc(var(--radius-lg)-4px)] px-5 font-medium"
        >
          {pending ? "Capturing…" : "Capture"}
        </Button>
      </div>
      <div className="flex min-h-5 justify-between gap-3">
        <p id="capture-error" className="text-[0.8333rem] text-destructive">
          {form.message}
        </p>
        {form.showCounter && (
          <span
            aria-hidden="true"
            className={cn(
              "shrink-0 text-[0.8333rem] tabular-nums",
              form.overLimit ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {`${String(form.length)} / 500`}
          </span>
        )}
      </div>
    </fetcher.Form>
  );
}
