import { BrandMark } from "@narrowleaf/components/brand-mark";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import type { ErrorStatus } from "../library/error-page-content.ts";
import { errorPageContent } from "../library/error-page-content.ts";
import { shortRequestId } from "../library/short-request-id.ts";

export function ErrorPage({
  status,
  requestId,
}: {
  status: ErrorStatus;
  requestId?: string | undefined;
}) {
  const content = errorPageContent[status];
  const location = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const reference =
    content.showReference && requestId !== undefined
      ? shortRequestId(requestId)
      : null;
  const actionPath = content.actionPath ?? location.pathname + location.search;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <title>{`${content.heading} · Narrowleaf`}</title>
      <header className="border-b border-border">
        <div className="mx-auto flex min-h-[68px] max-w-[960px] items-center px-6 py-3">
          <a
            href="/"
            className="flex min-h-11 items-center gap-2 text-foreground no-underline"
          >
            <BrandMark />
          </a>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="flex w-full max-w-[480px] flex-col items-start gap-4">
          <span className="inline-flex min-h-7 items-center rounded-full bg-muted px-3 font-mono text-[0.8125rem] text-muted-foreground">
            {status}
          </span>
          <h1
            ref={heading}
            tabIndex={-1}
            className="m-0 text-3xl leading-[1.15] font-semibold break-words"
          >
            {content.heading}
          </h1>
          <p className="m-0 text-base leading-[1.6] text-muted-foreground">
            {content.body}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a
              href={actionPath}
              className="inline-flex min-h-11 items-center rounded-[var(--radius-lg)] bg-primary px-5 text-base font-medium text-primary-foreground no-underline"
            >
              {content.actionLabel}
            </a>
          </div>
          {reference === null ? null : (
            <p className="mt-2 text-sm text-muted-foreground">
              If it keeps happening, mention this reference:{" "}
              <code>{reference}</code>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
