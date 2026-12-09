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
