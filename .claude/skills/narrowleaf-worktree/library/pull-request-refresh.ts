// Reads the open pull requests, then each one's checks and review threads, then joins Linear.
import type { EngineInterface } from "claude-code";

import type { PullRequestRow } from "../types";
import { currentCheckout } from "./checkout";
import type { GitHubSource, ListResult } from "./github-source";
import { newRow, parseRepository } from "./pull-requests";
import type { Sources } from "./sources";
import { changePullRequests, readPullRequests } from "./state";

type Engine = EngineInterface;

const maximumIssueLookups = 10;

async function refreshRow(
  github: GitHubSource,
  repository: string,
  row: PullRequestRow,
): Promise<{ row: PullRequestRow; isThrottled: boolean }> {
  const checks = await github.checks(repository, row.headSha);
  const threads = await github.threads(repository, row.number);
  const isThrottled = checks === "throttled" || threads === "throttled";
  // A string that isn't "throttled" is the reason a read failed. The old snapshot stays, marked.
  const failures = [checks, threads].filter(
    (result): result is string =>
      typeof result === "string" && result !== "throttled",
  );
  return {
    isThrottled,
    row: {
      ...row,
      readError: failures.length === 0 ? null : failures.join("; "),
      checks: typeof checks === "string" ? row.checks : checks,
      unresolvedThreads:
        typeof threads === "string"
          ? row.unresolvedThreads
          : threads.unresolved,
      isThreadCountComplete:
        typeof threads === "string" ? false : threads.isComplete,
    },
  };
}

async function fillIssueStatus(
  rows: readonly PullRequestRow[],
  sources: Sources,
): Promise<PullRequestRow[]> {
  const known = new Map<string, string | null>();
  const filled: PullRequestRow[] = [];
  for (const row of rows) {
    const identifier = row.issueIdentifier;
    if (
      identifier !== null &&
      !known.has(identifier) &&
      known.size < maximumIssueLookups
    ) {
      const found = await sources.linear.fetchIssue(identifier);
      known.set(identifier, found.kind === "ok" ? found.evidence.status : null);
    }
    filled.push({
      ...row,
      issueStatus: identifier === null ? null : (known.get(identifier) ?? null),
    });
  }
  return filled;
}

type Listed = Extract<ListResult, { kind: "ok" | "not-modified" }>;

/** The list's rows, each keeping what is already known about the same pull request. */
function mergeRows(
  previous: readonly PullRequestRow[],
  listed: Listed,
): PullRequestRow[] {
  if (listed.kind === "not-modified") return [...previous];
  const byNumber = new Map(previous.map((row) => [row.number, row]));
  return listed.items.map((item) => {
    const old = byNumber.get(item.number);
    if (old === undefined) return newRow(item);
    return {
      ...newRow(item),
      checks: old.checks,
      unresolvedThreads: old.unresolvedThreads,
      issueStatus: old.issueStatus,
    };
  });
}

function summaryMessage(
  isThrottled: boolean,
  failed: number,
  listed: Listed,
  count: number,
): string | null {
  if (isThrottled) {
    return "GitHub is throttling this client; some rows show their last snapshot.";
  }
  if (failed > 0) {
    return `${String(failed)} of ${String(count)} rows could not be re-read; they show their last snapshot.`;
  }
  const hasMore = listed.kind === "ok" && listed.hasMore;
  return hasMore
    ? `Showing the first ${String(count)} open pull requests.`
    : null;
}

type ReadRows = { github: GitHubSource; repository: string };

/** Reads every row's checks and threads, drawing as it goes; stops asking once GitHub throttles. */
async function readRows(
  $: Engine,
  target: ReadRows,
  rows: readonly PullRequestRow[],
): Promise<{ rows: PullRequestRow[]; isThrottled: boolean }> {
  const refreshed: PullRequestRow[] = [];
  let isThrottled = false;
  for (const row of rows) {
    const next: { row: PullRequestRow; isThrottled: boolean } = isThrottled
      ? { row, isThrottled }
      : await refreshRow(target.github, target.repository, row);
    isThrottled = next.isThrottled;
    refreshed.push(next.row);
    await changePullRequests($, (view) => ({
      ...view,
      rows: [...refreshed, ...rows.slice(refreshed.length)],
    }));
  }
  return { rows: refreshed, isThrottled };
}

export async function refreshPullRequests(
  $: Engine,
  sources: Sources,
): Promise<void> {
  const info = await currentCheckout($);
  const previous = await readPullRequests($);
  const repository = parseRepository(info?.remote ?? null);
  if (info === null || repository === null) {
    await changePullRequests($, () => ({
      ...previous,
      isLoading: false,
      message: "The checkout has no GitHub remote to read.",
    }));
    return;
  }
  await changePullRequests($, (view) => ({
    ...view,
    repository,
    isLoading: true,
  }));
  const github = sources.github(info.root);
  const listed = await github.listOpen(repository, previous.listEtag);
  if (listed.kind === "backoff" || listed.kind === "error") {
    await changePullRequests($, (view) => ({
      ...view,
      isLoading: false,
      isBackedOff: listed.kind === "backoff",
      message: `${listed.reason} Showing the snapshot from the last successful read.`,
    }));
    return;
  }
  // A 304 only means the list is unchanged. Checks and review threads are read either way.
  const rows = mergeRows(previous.rows, listed);
  const etag = listed.etag ?? previous.listEtag;
  await changePullRequests($, (view) => ({
    ...view,
    rows,
    listEtag: etag,
    isBackedOff: false,
    message: null,
  }));
  const read = await readRows($, { github, repository }, rows);
  const withIssues = await fillIssueStatus(read.rows, sources);
  const now = await $.clock.now();
  const failed = withIssues.filter((row) => row.readError !== null).length;
  await changePullRequests($, (view) => ({
    ...view,
    rows: withIssues,
    // Only a read that succeeded for every row counts as an observation.
    observedAt: failed === 0 && !read.isThrottled ? now : view.observedAt,
    isLoading: false,
    isBackedOff: read.isThrottled,
    message: summaryMessage(read.isThrottled, failed, listed, rows.length),
  }));
}
