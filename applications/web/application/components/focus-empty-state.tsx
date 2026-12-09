import { buttonVariants } from "@narrowleaf/components/button";
import Target from "lucide-react/icons/target";
import { Link } from "react-router";

export function FocusEmptyState() {
  return (
    <section className="flex flex-col items-center gap-2 rounded-xl bg-muted px-6 py-12 text-center">
      <Target aria-hidden="true" className="size-8 text-primary" />
      <h2 className="text-lg font-semibold">No next actions</h2>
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
