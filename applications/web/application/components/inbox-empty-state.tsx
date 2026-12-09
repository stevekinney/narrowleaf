import InboxIcon from "lucide-react/icons/inbox";

export function InboxEmptyState() {
  return (
    <section className="flex flex-col items-center gap-2 rounded-xl bg-muted px-5 py-10 text-center md:px-6 md:py-12">
      <InboxIcon aria-hidden="true" className="size-8 text-primary" />
      <h2 className="text-lg font-semibold">Your Inbox is clear</h2>
      <p className="max-w-90 text-sm leading-normal text-muted-foreground">
        Capture anything that has your attention. Deciding what it means can
        wait.
      </p>
    </section>
  );
}
