import { useLayoutEffect, useRef } from "react";
import { useFetchers } from "react-router";
import {
  focusFallbackIds,
  focusTargetAfterCompletion,
  type CompletionList,
} from "./focus-after-completion.ts";

const keyPrefix = "complete-";

type FocusParameters = {
  /** The ids the loader returned, in the order they are listed. */
  visibleIds: readonly string[];
  onLaterPage: boolean;
  /** Where focus goes when the last row is gone; the Inbox by default. */
  list?: CompletionList;
};

type Previous = { visibleIds: readonly string[]; onLaterPage: boolean };

function focusElement(id: string): boolean {
  const element = document.getElementById(id);
  element?.focus();
  return element !== null;
}

/**
 * The first list row that is left, else the list's own fallback (the capture field on the first
 * Inbox page, the Focus heading), or `main` when the page the person was on is gone. The fallback
 * follows what the previous render said, because the resulting URL is already the list's first
 * page by the time this runs.
 */
function focusAfterLastRow(
  list: CompletionList,
  wasOnLaterPage: boolean,
): void {
  for (const id of focusFallbackIds(list, wasOnLaterPage)) {
    if (focusElement(id)) return;
  }
}

function focusNext(
  completedIds: readonly string[],
  context: {
    list: CompletionList;
    previous: Previous;
    visibleIds: readonly string[];
    pendingIds: ReadonlySet<string>;
  },
): void {
  const { list, previous, visibleIds, pendingIds } = context;
  const stillVisible = new Set(visibleIds);
  const unavailable = new Set([
    ...pendingIds,
    ...previous.visibleIds.filter((id) => !stillVisible.has(id)),
  ]);
  const [completedId] = completedIds;
  const target =
    completedId === undefined
      ? null
      : focusTargetAfterCompletion(
          previous.visibleIds,
          completedId,
          unavailable,
        );
  if (target !== null && focusElement(`task-${target}`)) return;
  focusAfterLastRow(list, previous.onLaterPage);
}

/**
 * After a row leaves because its checkbox was ticked, puts focus on the row that took its place
 * (or the one above, or the capture field). It reads the rows' fetchers, so no row has to tell
 * it anything, and it only acts when focus was lost with the row: a person who moved focus
 * elsewhere keeps it there.
 */
export function useFocusAfterCompletion({
  visibleIds,
  onLaterPage,
  list = "inbox",
}: FocusParameters): void {
  const fetchers = useFetchers();
  const submittedIds = useRef(new Set<string>());
  const pendingIds = useRef(new Set<string>());
  const previous = useRef<Previous>({ visibleIds, onLaterPage });

  // Runs after every render and before the effect below, so the ids that were in flight are
  // noted even though the finished fetcher is gone by the render that drops its row.
  useLayoutEffect(() => {
    pendingIds.current = new Set(
      fetchers
        .filter(
          (fetcher) =>
            fetcher.key.startsWith(keyPrefix) && fetcher.state !== "idle",
        )
        .map((fetcher) => fetcher.key.slice(keyPrefix.length)),
    );
    for (const id of pendingIds.current) submittedIds.current.add(id);
  });

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { visibleIds, onLaterPage };
    const stillVisible = new Set(visibleIds);
    const completedIds = before.visibleIds.filter(
      (id) => !stillVisible.has(id) && submittedIds.current.has(id),
    );
    if (completedIds.length === 0) return;
    for (const id of completedIds) submittedIds.current.delete(id);
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    focusNext(completedIds, {
      list,
      previous: before,
      visibleIds,
      pendingIds: pendingIds.current,
    });
  }, [visibleIds.join(",")]);
}
