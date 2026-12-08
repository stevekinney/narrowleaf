import { randomBytes } from "node:crypto";
import { join } from "node:path";

/**
 * The state directory for this end-to-end run. Playwright starts its web server before global
 * setup, so the run id is made when the configuration loads; `??=` keeps it the same in every
 * Playwright process (documentation/decisions/0008-per-worktree-local-state.md).
 */
export function endToEndStateDirectory(): string {
  const runId =
    (process.env.NARROWLEAF_END_TO_END_RUN_ID ??= `${String(Date.now())}-${randomBytes(2).toString("hex")}`);
  return join(
    import.meta.dirname,
    "../../applications/web/.wrangler",
    `e2e-${runId}`,
  );
}
