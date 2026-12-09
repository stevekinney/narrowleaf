import { cn } from "@narrowleaf/components/class-names";
import CircleAlert from "lucide-react/icons/circle-alert";
import { useConnectionState } from "../library/connection-state.ts";
import { visibleBanner } from "../library/visible-banner.ts";

const containerClasses =
  "flex flex-wrap items-start gap-x-3.5 gap-y-3 rounded-lg border px-4 py-3.5";

/** A full navigation, not React Router's `Link`: signing in again must reload the page. */
const signInAgainPath = "/sign-in?return=%2Finbox&notice=session-ended";

/**
 * Says the browser is offline or the session ended, above the capture field. It's its own markup
 * rather than `Notice` because the session-ended banner has a link and a wider layout. It never
 * moves focus; the capture button and the checkboxes read the same state.
 */
export function ConnectionBanners() {
  const { offline, sessionEnded } = useConnectionState();
  const banner = visibleBanner({ offline, sessionEnded });
  if (banner === null) return null;
  const ended = banner === "session-ended";
  return (
    <div
      key={banner}
      role={ended ? "alert" : "status"}
      className={cn(
        containerClasses,
        ended
          ? "border-destructive bg-destructive/12"
          : "border-warning bg-warning/12",
      )}
    >
      <CircleAlert
        aria-hidden="true"
        className={cn(
          "mt-px size-5 shrink-0",
          ended ? "text-destructive" : "text-warning",
        )}
      />
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-0.5">
        <p className="text-[0.9375rem] font-semibold">
          {ended ? "Your session ended" : "You're offline"}
        </p>
        <p className="text-sm leading-normal text-muted-foreground">
          {ended
            ? "Sign in again to save. What you typed is kept on this device until you're back."
            : "You can read what's here. Capturing and completing will work again when you reconnect."}
        </p>
      </div>
      {ended && (
        <a
          href={signInAgainPath}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-foreground px-3.5 text-sm font-medium text-background no-underline"
        >
          Sign in again
        </a>
      )}
    </div>
  );
}
