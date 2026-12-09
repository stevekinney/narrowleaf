import { useEffect, useRef, type RefObject } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { completeOutcome, type CompleteOutcome } from "./complete-outcome.ts";
import { useConnectionState } from "./connection-state.ts";
import { useAnnounce } from "./status-announcement.tsx";

type CompleteTaskParameters = { id: string; title: string };

type Reference = {
  checkbox: RefObject<HTMLInputElement | null>;
  retry: RefObject<HTMLButtonElement | null>;
};

/**
 * Where focus is allowed to be taken from: this row's own checkbox, the body (what the browser
 * reports when the focused element went away) or anything inside the row. A person who has moved
 * on to something else keeps their place.
 */
function focusIsFree(checkbox: HTMLInputElement | null): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return (
    active === checkbox || checkbox?.closest("li")?.contains(active) === true
  );
}

/** Runs once for each result from the server: `fetcher.data` has a new identity every time. */
function useOutcomeEffects(
  outcome: CompleteOutcome,
  result: unknown,
  title: string,
): void {
  const announce = useAnnounce();
  const { markSessionEnded } = useConnectionState();
  const revalidator = useRevalidator();
  useEffect(() => {
    if (outcome === "ok") announce(`“${title}” moved to Done.`);
    // A 404 skips the automatic revalidation, so ask for it: the row is already gone.
    if (outcome === "not-found") void revalidator.revalidate();
    if (outcome === "session-ended") markSessionEnded();
  }, [result]);
}

/** Moves focus to `Try again` once the failure block is on screen, unless the person went elsewhere. */
function useFailureFocus(
  failed: boolean,
  result: unknown,
  reference: Reference,
): void {
  useEffect(() => {
    if (failed && focusIsFree(reference.checkbox.current)) {
      reference.retry.current?.focus();
    }
  }, [failed, result]);
}

/**
 * One Inbox row's fetcher and everything derived from it. The key is the task's own, so a
 * failure on one row survives the revalidation another row's success causes. The box is
 * controlled by `pending` alone: it is checked while a save is in flight and unchecked otherwise.
 */
export function useCompleteTask({ id, title }: CompleteTaskParameters) {
  // With no `action`, the submit goes to the route that rendered the row: Inbox or Focus.
  const fetcher = useFetcher({ key: `complete-${id}` });
  const checkboxReference = useRef<HTMLInputElement>(null);
  const retryReference = useRef<HTMLButtonElement>(null);
  const pending = fetcher.state !== "idle";
  const outcome = completeOutcome(fetcher.data);
  const failed = !pending && outcome === "failed";
  useOutcomeEffects(outcome, fetcher.data, title);
  useFailureFocus(failed, fetcher.data, {
    checkbox: checkboxReference,
    retry: retryReference,
  });
  const submit = () => {
    void fetcher.submit({ intent: "complete", id }, { method: "post" });
  };
  return {
    checked: pending,
    pending,
    failed,
    hidden: !pending && outcome === "not-found",
    submit,
    retry: () => {
      submit();
      // The button unmounts as the row goes pending, so focus has to move first.
      checkboxReference.current?.focus();
    },
    checkboxReference,
    retryReference,
  };
}
