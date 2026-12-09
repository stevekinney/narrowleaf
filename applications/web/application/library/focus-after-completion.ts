/**
 * Which row takes focus after a row leaves: the first later row that is still available, else the
 * first earlier one, else `null`. `visibleIds` is the list as it was before the row left, newest
 * first, so "later" is further down. A completed id that isn't in the list returns `null`.
 */
export function focusTargetAfterCompletion(
  visibleIds: readonly string[],
  completedId: string,
  unavailableIds: ReadonlySet<string>,
): string | null {
  const index = visibleIds.indexOf(completedId);
  if (index === -1) return null;
  const available = (id: string) => !unavailableIds.has(id);
  const later = visibleIds.slice(index + 1).find(available);
  if (later !== undefined) return later;
  return visibleIds.slice(0, index).findLast(available) ?? null;
}

/** The two lists whose rows complete in place. */
export type CompletionList = "inbox" | "focus";

/**
 * The elements to try, in order, when no row is left to take focus. The Inbox hands it back to the
 * capture field (not on a later page, which has none); Focus has no field, so it goes to its
 * heading. `main` is last in both.
 */
export function focusFallbackIds(
  list: CompletionList,
  wasOnLaterPage: boolean,
): string[] {
  if (list === "focus") return ["focus-heading", "main"];
  return wasOnLaterPage ? ["main"] : ["capture", "main"];
}
