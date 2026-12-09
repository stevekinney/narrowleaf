import { buttonVariants } from "@narrowleaf/components/button";
import ArrowLeft from "lucide-react/icons/arrow-left";
import ArrowRight from "lucide-react/icons/arrow-right";
import { Link } from "react-router";
import { formatTaskCount } from "../library/format-task-count.ts";

type DonePagesNavigationProperties = {
  total: number;
  nextCursor: string | null;
  onLaterPage: boolean;
};

const linkClassName = buttonVariants({
  variant: "outline",
  className: "inline-flex items-center gap-2 border-border",
});

function OlderLink({ nextCursor }: { nextCursor: string }) {
  return (
    <Link
      to={`/inbox/done?cursor=${encodeURIComponent(nextCursor)}`}
      className={linkClassName}
    >
      Older
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

/** Plain links to `?cursor=` pages, so paging works without JavaScript. */
export function DonePagesNavigation({
  total,
  nextCursor,
  onLaterPage,
}: DonePagesNavigationProperties) {
  if (total === 0 || (total <= 20 && !onLaterPage)) return null;
  const count = formatTaskCount(total).badge;
  const older =
    nextCursor === null ? null : <OlderLink nextCursor={nextCursor} />;
  return (
    <nav
      aria-label="Pages"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      {onLaterPage ? (
        <>
          <span className="text-sm text-muted-foreground">
            {`Older tasks · ${count} in all`}
          </span>
          <div className="flex items-center gap-2">
            <Link to="/inbox/done" className={linkClassName}>
              <ArrowLeft aria-hidden="true" />
              Newest
            </Link>
            {older}
          </div>
        </>
      ) : (
        <>
          <span className="text-sm text-muted-foreground">
            {`Newest 20 of ${count}`}
          </span>
          {older}
        </>
      )}
    </nav>
  );
}
