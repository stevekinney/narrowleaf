import { cn } from "@narrowleaf/components/class-names";
import { Link } from "react-router";

const linkClassName =
  "flex min-h-11 items-center justify-center rounded-md px-4 text-sm md:min-h-9";
const currentClassName =
  "bg-background font-semibold text-foreground shadow-sm";
const otherClassName = "font-medium text-muted-foreground";

/** To do and Done are two filters on one list, so they're links to two pages, not a toggle. */
export function ListFilterNavigation({
  current,
}: {
  current: "todo" | "done";
}) {
  return (
    <nav
      aria-label="Show tasks"
      className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted p-1 md:inline-flex md:w-auto"
    >
      <Link
        to="/inbox"
        aria-current={current === "todo" ? "page" : undefined}
        className={cn(
          linkClassName,
          current === "todo" ? currentClassName : otherClassName,
        )}
      >
        To do
      </Link>
      <Link
        to="/inbox/done"
        aria-current={current === "done" ? "page" : undefined}
        className={cn(
          linkClassName,
          current === "done" ? currentClassName : otherClassName,
        )}
      >
        Done
      </Link>
    </nav>
  );
}
