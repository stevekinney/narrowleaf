// How old an observation is, in words, and whether it is old enough to call stale.

export const staleAfterMilliseconds = 5 * 60_000;

export type Age = { text: string; isStale: boolean };

/** "just now", "12 s ago", "3 min ago": the age alone, with no timestamp. */
export function ageWords(observedAt: number, now: number): string {
  const seconds = Math.round(Math.max(0, now - observedAt) / 1000);
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${String(seconds)} s ago`;
  if (seconds < 3600) return `${String(Math.round(seconds / 60))} min ago`;
  return `${String(Math.round(seconds / 3600))} h ago`;
}

export function describeAge(
  observedAt: number | null,
  now: number,
  staleAfter: number = staleAfterMilliseconds,
): Age {
  if (observedAt === null) return { text: "not observed yet", isStale: true };
  const elapsed = Math.max(0, now - observedAt);
  const seconds = Math.round(elapsed / 1000);
  let text: string;
  if (seconds < 5) text = "just now";
  else if (seconds < 60) text = `${String(seconds)} s ago`;
  else if (seconds < 3600) text = `${String(Math.round(seconds / 60))} min ago`;
  else text = `${String(Math.round(seconds / 3600))} h ago`;
  const isStale = elapsed > staleAfter;
  return {
    text: `${new Date(observedAt).toISOString()} (${text})${isStale ? ", stale" : ""}`,
    isStale,
  };
}
