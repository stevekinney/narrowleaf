const windowMilliseconds = 60_000;
const writesPerWindow = 120;

export type WriteAllowance =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Counts one write against the person's 120 a minute
 * (documentation/decisions/0016-error-contract-and-request-ids.md). It runs inside the caller's
 * `transactionSync` and adds no version bump of its own.
 */
export function takeWriteAllowance(
  sql: SqlStorage,
  now: number,
): WriteAllowance {
  sql.exec(
    "INSERT OR IGNORE INTO write_limit (id, window_started_at, count) VALUES (1, ?, 0)",
    now,
  );
  const row = sql
    .exec<{ window_started_at: number; count: number }>(
      "SELECT window_started_at, count FROM write_limit WHERE id = 1",
    )
    .one();
  // Exactly 60,000 ms is still inside the window.
  if (now - row.window_started_at > windowMilliseconds) {
    sql.exec(
      "UPDATE write_limit SET window_started_at = ?, count = 1 WHERE id = 1",
      now,
    );
    return { allowed: true };
  }
  if (row.count >= writesPerWindow) {
    const remaining = row.window_started_at + windowMilliseconds - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)),
    };
  }
  sql.exec("UPDATE write_limit SET count = count + 1 WHERE id = 1");
  return { allowed: true };
}
