import { cn } from "./library/class-names.ts";

type BrandMarkProperties = {
  /** Mark size in pixels. Default 22. */
  markSize?: number;
  /** Classes for the wordmark text. Default `text-lg`. */
  wordmarkClassName?: string;
  className?: string;
};

export function BrandMark({
  markSize = 22,
  wordmarkClassName = "text-lg",
  className,
}: BrandMarkProperties) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg
        width={markSize}
        height={markSize}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0 text-primary"
      >
        <path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z" />
        <path d="M5 19 13 11" />
      </svg>
      <span className={cn("font-serif font-semibold", wordmarkClassName)}>
        Narrowleaf
      </span>
    </span>
  );
}
