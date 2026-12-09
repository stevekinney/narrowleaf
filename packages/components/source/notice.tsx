import CircleAlert from "lucide-react/icons/circle-alert";
import type { ReactNode } from "react";
import { cn } from "./library/class-names.ts";

type NoticeProperties = {
  tone: "warning" | "destructive" | "success" | "info";
  /** `alert` interrupts a screen reader; `status` waits for a pause. */
  role: "alert" | "status";
  title: string;
  body: ReactNode;
  className?: string;
};

// Written out in full so Tailwind sees every class. The fill is the tone at 12% over `card`, read from
// the plain `:root` roles because `@theme inline` may not emit the `--color-*` copies.
const toneClasses = {
  warning:
    "border-warning text-warning bg-[color-mix(in_oklch,var(--warning)_12%,var(--card))]",
  destructive:
    "border-destructive text-destructive bg-[color-mix(in_oklch,var(--destructive)_12%,var(--card))]",
  success:
    "border-success text-success bg-[color-mix(in_oklch,var(--success)_12%,var(--card))]",
  info: "border-info text-info bg-[color-mix(in_oklch,var(--info)_12%,var(--card))]",
};

/** The icon is the only part in the tone's colour: the title and body keep the text roles. */
export function Notice({
  tone,
  role,
  title,
  body,
  className,
}: NoticeProperties) {
  return (
    <div
      role={role}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-3.5 py-3",
        toneClasses[tone],
        className,
      )}
    >
      <CircleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="flex flex-col gap-0.5">
        <p className="text-[0.9375rem] font-semibold text-foreground">
          {title}
        </p>
        <p className="text-sm leading-normal text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
