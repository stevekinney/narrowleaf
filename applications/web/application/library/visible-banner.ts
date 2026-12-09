export type BannerKind = "offline" | "session-ended";

type ConnectionFlags = { offline: boolean; sessionEnded: boolean };

/**
 * Which banner to show. A session that ended wins over being offline: it's the one the person
 * has to act on, and signing in again needs a connection anyway.
 */
export function visibleBanner({
  offline,
  sessionEnded,
}: ConnectionFlags): BannerKind | null {
  if (sessionEnded) return "session-ended";
  return offline ? "offline" : null;
}
