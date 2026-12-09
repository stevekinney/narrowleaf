/**
 * What a row's fetcher last heard from the Inbox action, in the terms the row cares about.
 * `failed` is every error the person can try again; `not-found` and `session-ended` have their
 * own handling and show no failure block.
 */
export type CompleteOutcome =
  "none" | "ok" | "not-found" | "session-ended" | "failed";

const retryableErrors = new Set(["unavailable", "rate-limited", "invalid"]);

export function completeOutcome(result: unknown): CompleteOutcome {
  if (typeof result !== "object" || result === null) return "none";
  if ("ok" in result) return "ok";
  if (!("error" in result)) return "none";
  const { error } = result;
  if (error === "not-found" || error === "session-ended") return error;
  return typeof error === "string" && retryableErrors.has(error)
    ? "failed"
    : "none";
}
