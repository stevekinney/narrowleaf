import { BrandMark } from "@narrowleaf/components/brand-mark";
import { cn } from "@narrowleaf/components/class-names";
import type { ReactNode } from "react";

type AuthenticationPageProperties = {
  children: ReactNode;
  /** Full width above the page on the phone; the caller hides it from 640 px. */
  banner?: ReactNode;
  /** Below the panel; the caller hides it from 640 px when it is a phone-only line. */
  footer?: ReactNode;
  panelClassName?: string;
};

/** The shell the sign-up, sign-in and development sign-in pages share. `sm:` (640 px) is the one breakpoint. */
export function AuthenticationPage({
  children,
  banner,
  footer,
  panelClassName,
}: AuthenticationPageProperties) {
  return (
    <main className="flex min-h-dvh flex-col bg-background sm:items-center sm:justify-center sm:gap-7 sm:bg-muted sm:px-5 sm:py-12">
      {banner}
      <div className="flex flex-1 flex-col px-5 pt-4 pb-8 sm:contents">
        <div className="flex min-h-11 items-center sm:hidden">
          <BrandMark markSize={24} />
        </div>
        <div className="hidden sm:block">
          <BrandMark
            markSize={28}
            wordmarkClassName="text-xl"
            className="gap-2.5"
          />
        </div>
        <div
          data-slot="authentication-panel"
          className={cn(
            "flex flex-1 flex-col justify-center gap-6 sm:w-full sm:max-w-104 sm:flex-none sm:justify-start sm:rounded-xl sm:border sm:bg-card sm:p-8 sm:text-card-foreground",
            panelClassName,
          )}
        >
          {children}
        </div>
        {footer}
      </div>
    </main>
  );
}
