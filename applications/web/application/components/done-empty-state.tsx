import { buttonVariants } from "@narrowleaf/components/button";
import CircleCheck from "lucide-react/icons/circle-check";
import { Link } from "react-router";

export function DoneEmptyState() {
  return (
    <section className="flex flex-col items-center gap-2 rounded-xl bg-muted px-6 py-12 text-center">
      <CircleCheck aria-hidden="true" className="size-8 text-primary" />
      <h2 className="text-lg font-semibold">Nothing done yet</h2>
      <p className="max-w-90 text-sm leading-normal text-muted-foreground">
        Tasks you check off in your Inbox show up here.
      </p>
      <Link
        to="/inbox"
        className={buttonVariants({
          variant: "default",
          className: "mt-2 min-h-11 md:min-h-10",
        })}
      >
        Go to your Inbox
      </Link>
    </section>
  );
}
