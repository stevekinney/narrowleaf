import { BrandMark } from "@narrowleaf/components/brand-mark";
import { cn } from "@narrowleaf/components/class-names";
import { Link, useLocation } from "react-router";
import { formatTaskCount } from "../library/format-task-count.ts";
import {
  ariaCurrentFor,
  isFocusCurrent,
  isInboxCurrent,
} from "../library/signed-in-navigation.ts";
import { AccountMenu } from "./account-menu.tsx";

type SignedInHeaderProperties = { displayName: string; inboxTotal: number };

/** The brand, the lists and the account menu. The lists wrap under the other two on a phone. */
export function SignedInHeader({
  displayName,
  inboxTotal,
}: SignedInHeaderProperties) {
  const { pathname } = useLocation();
  const current = isInboxCurrent(pathname);
  const focusCurrent = isFocusCurrent(pathname);
  const count = formatTaskCount(inboxTotal);
  return (
    <header className="border-b border-border">
      <div className="mx-auto flex max-w-240 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 md:gap-y-3 md:px-6 md:py-3">
        <Link
          to="/inbox"
          className="flex min-h-11 items-center text-foreground no-underline"
        >
          <BrandMark />
        </Link>
        <nav
          aria-label="Lists"
          className="order-last w-full md:order-none md:mr-auto md:ml-2 md:w-auto"
        >
          <Link
            to="/inbox"
            aria-current={ariaCurrentFor(current)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-[0.9375rem] font-semibold md:min-h-9 md:text-sm",
              current
                ? "bg-secondary text-secondary-foreground"
                : "text-foreground",
            )}
          >
            Inbox
            <span
              aria-hidden="true"
              className="min-w-[22px] rounded-full bg-primary px-[7px] py-px text-center text-xs text-primary-foreground"
            >
              {count.badge}
            </span>
            <span className="sr-only">{`, ${count.description}`}</span>
          </Link>
          <Link
            to="/focus"
            aria-current={ariaCurrentFor(focusCurrent)}
            className={cn(
              "inline-flex min-h-11 items-center rounded-lg px-3.5 text-[0.9375rem] font-semibold md:min-h-9 md:text-sm",
              focusCurrent
                ? "bg-secondary text-secondary-foreground"
                : "text-foreground",
            )}
          >
            Focus
          </Link>
        </nav>
        <AccountMenu displayName={displayName} />
      </div>
    </header>
  );
}
