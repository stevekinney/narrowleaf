// Re-reads the open pull requests' checks once a minute while the session is open, through the same
// refresh the Pull requests tab uses, and tells the person when a run that was pending settles.
// Plain functions, not a hook: register.tsx owns `session.start`, and calls `startCheckPolling`
// from it; the `session.end` hook in stop-server.ts calls `stopCheckPolling`.
import type { EngineInterface, PluginOptions, Timer } from "claude-code";

import type { PullRequestRow } from "../../types";
import { refreshPullRequests } from "../../library/pull-request-refresh";
import { createSources } from "../../library/sources";
import { readPullRequests } from "../../library/state";

type Engine = EngineInterface;

export const pollPeriodMilliseconds = 60_000;
// After a throttled read, skip 1, 2, 4, 8 then 15 ticks (never more than a quarter hour).
const maximumSkippedTicks = 15;
export const checksChime = "assets/ready-chime.wav";

type Settled = "passing" | "failing";

type Poller = {
  timer: Timer | null;
  isReading: boolean;
  skip: number;
  throttledReads: number;
  /** The last rollup state seen for each open pull request, by number. */
  known: Map<number, string>;
};

const poller: Poller = {
  timer: null,
  isReading: false,
  skip: 0,
  throttledReads: 0,
  known: new Map(),
};

function stateOf(row: PullRequestRow): string | null {
  return row.checks === null ? null : row.checks.state;
}

/** Pending before, passing or failing now. Anything else is no news. */
export function settledChecks(
  known: ReadonlyMap<number, string>,
  rows: readonly PullRequestRow[],
): { number: number; state: Settled }[] {
  const settled: { number: number; state: Settled }[] = [];
  for (const row of rows) {
    const state = stateOf(row);
    if (known.get(row.number) !== "pending") continue;
    if (state === "passing" || state === "failing") {
      settled.push({ number: row.number, state });
    }
  }
  return settled;
}

export function describeSettled(
  settled: readonly { number: number; state: Settled }[],
): string {
  return settled
    .map((entry) => `#${String(entry.number)} checks ${entry.state}`)
    .join(" · ");
}

function remember(rows: readonly PullRequestRow[]): void {
  const open = new Set(rows.map((row) => row.number));
  for (const number of poller.known.keys()) {
    if (!open.has(number)) poller.known.delete(number);
  }
  for (const row of rows) {
    const state = stateOf(row);
    if (state !== null) poller.known.set(row.number, state);
  }
}

async function chime($: Engine): Promise<void> {
  // The chime is a file of the mod; with none beside it, the toast stands alone.
  const path = `${$.plugin.root}/${checksChime}`;
  if (!(await $.fs.exists(path).catch(() => false))) return;
  // Heard or not, the toast has shown: a terminal with no player rejects, and that is fine.
  await $.audio
    .play({ asset: checksChime }, { gain: 0.8 })
    .catch(() => undefined);
}

function applyBackoff(isBackedOff: boolean): void {
  if (!isBackedOff) {
    poller.throttledReads = 0;
    poller.skip = 0;
    return;
  }
  poller.throttledReads += 1;
  poller.skip = Math.min(2 ** (poller.throttledReads - 1), maximumSkippedTicks);
}

/** One tick: read, compare with what the last tick saw, and say what settled. */
export async function pollChecksOnce(
  $: Engine,
  options: PluginOptions,
): Promise<void> {
  if (poller.isReading) return;
  if (poller.skip > 0) {
    poller.skip -= 1;
    return;
  }
  poller.isReading = true;
  try {
    // A refresh the person started in the pane may already have moved the rows: the first tick
    // takes that as its baseline, and a later one compares with the last tick.
    const before = await readPullRequests($);
    if (poller.known.size === 0) remember(before.rows);
    await refreshPullRequests($, createSources($, options));
    const after = await readPullRequests($);
    const settled = settledChecks(poller.known, after.rows);
    remember(after.rows);
    applyBackoff(after.isBackedOff);
    if (settled.length === 0) return;
    $.ui.toast(describeSettled(settled));
    await chime($);
  } catch {
    // A failed read is the view's business (it keeps its last snapshot); the next tick tries again.
  } finally {
    poller.isReading = false;
  }
}

/** Starts the minute timer once; calling it again while it runs does nothing. */
export function startCheckPolling($: Engine, options: PluginOptions): void {
  if (poller.timer !== null) return;
  poller.timer = $.clock.every(pollPeriodMilliseconds, () => {
    void pollChecksOnce($, options);
  });
}

/** Stops the timer and forgets what it knew. Safe to call when nothing runs. */
export function stopCheckPolling(): void {
  poller.timer?.cancel();
  poller.timer = null;
  poller.isReading = false;
  poller.skip = 0;
  poller.throttledReads = 0;
  poller.known.clear();
}
