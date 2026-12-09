// Pure parts of the pull request queue: parsing what `gh` printed, rolling checks up at the head
// commit, counting review threads across pages, and the words each row shows.
import type {
  CheckRollup,
  CloudflareView,
  PullRequestRow,
  PullRequestView,
} from "../types";
import { previewForRevision } from "./cloudflare-evidence";
import { describeAge } from "./freshness";
import { isWebAddress } from "./local-status";

/** `https://github.com/o/r.git` and `git@github.com:o/r.git` both name o/r. */
export function parseRepository(remote: string | null): string | null {
  if (remote === null) return null;
  const match =
    /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      remote.trim(),
    );
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : `${match[1]}/${match[2]}`;
}

export type HttpResponse = {
  status: number;
  etag: string | null;
  /** True when GitHub says more pages exist than the one read. */
  hasNextPage: boolean;
  body: string;
};

/** Reads `gh api -i` output: headers, a blank line, the body. A 304 exits 1 but still prints headers. */
export function parseHttpResponse(stdout: string): HttpResponse | null {
  const normalized = stdout.replace(/\r\n/g, "\n");
  const split = normalized.indexOf("\n\n");
  const head = split === -1 ? normalized : normalized.slice(0, split);
  const body = split === -1 ? "" : normalized.slice(split + 2);
  const lines = head.split("\n");
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(lines[0] ?? "");
  if (status?.[1] === undefined) return null;
  let etag: string | null = null;
  let hasNextPage = false;
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    const name = line.slice(0, colon).toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (name === "etag") etag = value;
    if (name === "link" && /rel="next"/.test(value)) hasNextPage = true;
  }
  return { status: Number(status[1]), etag, hasNextPage, body };
}

/** A weak ETag and the strong one GitHub echoes on a 304 are the same validator. */
export function sameEtag(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  return a.replace(/^W\//, "") === b.replace(/^W\//, "");
}

export type PullListItem = {
  number: number;
  title: string;
  url: string;
  headRef: string;
  headSha: string;
  isDraft: boolean;
};

type RawPull = {
  number?: unknown;
  title?: unknown;
  html_url?: unknown;
  draft?: unknown;
  head?: { sha?: unknown; ref?: unknown };
};

function readPull(pull: RawPull): PullListItem | null {
  const { number, title, html_url: url, head } = pull;
  const sha = head?.sha;
  const ref = head?.ref;
  if (typeof number !== "number" || typeof title !== "string") return null;
  if (typeof url !== "string" || !isWebAddress(url)) return null;
  if (typeof sha !== "string" || typeof ref !== "string") return null;
  return {
    number,
    title,
    url,
    headRef: ref,
    headSha: sha,
    isDraft: pull.draft === true,
  };
}

export function parsePullList(body: string): PullListItem[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const items: PullListItem[] = [];
  for (const entry of parsed as RawPull[]) {
    const item = readPull(entry);
    if (item === null) return null;
    items.push(item);
  }
  return items;
}

const passing = new Set(["success", "neutral", "skipped"]);

/** Rolls check runs up for one commit. The result carries the commit it describes. */
export function rollupChecks(
  body: string,
  headSha: string,
): CheckRollup | null {
  let parsed: { total_count?: unknown; check_runs?: unknown };
  try {
    parsed = JSON.parse(body) as typeof parsed;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.check_runs)) return null;
  const runs = parsed.check_runs as {
    name?: string;
    status?: string;
    conclusion?: string | null;
  }[];
  if (runs.length === 0) return { headSha, state: "none", failing: [] };
  const failing = runs
    .filter(
      (run) => run.status === "completed" && !passing.has(run.conclusion ?? ""),
    )
    .map((run) => run.name ?? "unnamed check");
  const isIncomplete =
    runs.some((run) => run.status !== "completed") ||
    (typeof parsed.total_count === "number" &&
      parsed.total_count > runs.length);
  if (failing.length > 0) return { headSha, state: "failing", failing };
  return { headSha, state: isIncomplete ? "pending" : "passing", failing: [] };
}

export type ThreadPage = {
  unresolved: number;
  hasNextPage: boolean;
  endCursor: string | null;
};

export function parseThreadPage(body: string): ThreadPage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const threads = (
    parsed as {
      data?: {
        repository?: {
          pullRequest?: {
            reviewThreads?: {
              pageInfo?: { hasNextPage?: unknown; endCursor?: unknown };
              nodes?: { isResolved?: unknown }[];
            };
          };
        };
      };
    }
  ).data?.repository?.pullRequest?.reviewThreads;
  if (threads === undefined || !Array.isArray(threads.nodes)) return null;
  return {
    unresolved: threads.nodes.filter((node) => node.isResolved === false)
      .length,
    hasNextPage: threads.pageInfo?.hasNextPage === true,
    endCursor:
      typeof threads.pageInfo?.endCursor === "string"
        ? threads.pageInfo.endCursor
        : null,
  };
}

/** Adds one page to a running count. The count is complete only when no page remains. */
export function addThreadPage(
  total: { unresolved: number; isComplete: boolean },
  page: ThreadPage,
): { unresolved: number; isComplete: boolean } {
  return {
    unresolved: total.unresolved + page.unresolved,
    isComplete: !page.hasNextPage,
  };
}

export function issueIdentifierIn(...texts: string[]): string | null {
  for (const text of texts) {
    const match = /\bNL-(\d+)\b/i.exec(text);
    if (match?.[1] !== undefined) return `NL-${match[1]}`;
  }
  return null;
}

export function newRow(item: PullListItem): PullRequestRow {
  return {
    ...item,
    checks: null,
    unresolvedThreads: 0,
    isThreadCountComplete: false,
    readError: null,
    issueIdentifier: issueIdentifierIn(item.title, item.headRef),
    issueStatus: null,
  };
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function describeChecks(row: PullRequestRow): string {
  const { checks } = row;
  if (checks === null) return "Checks: not read yet";
  if (checks.headSha !== row.headSha) {
    return `Checks: stale, they describe ${shortSha(checks.headSha)}, not the head ${shortSha(row.headSha)}`;
  }
  if (row.readError !== null) {
    return `Checks: last read failed (${row.readError}); these are an older snapshot`;
  }
  const head = shortSha(row.headSha);
  if (checks.state === "failing") {
    return `Checks at ${head}: failing (${checks.failing.join(", ")})`;
  }
  if (checks.state === "none") return `Checks at ${head}: none reported`;
  return `Checks at ${head}: ${checks.state}`;
}

export function describeThreads(row: PullRequestRow): string {
  if (!row.isThreadCountComplete) {
    const so =
      row.unresolvedThreads === 0
        ? ""
        : ` (${String(row.unresolvedThreads)} so far)`;
    return `Review threads: Counting${so}`;
  }
  return `Review threads: ${String(row.unresolvedThreads)} unresolved`;
}

export function describePreview(
  row: PullRequestRow,
  cloudflare: CloudflareView,
): string {
  const preview = previewForRevision(cloudflare, row.headSha);
  if (preview === null) return "Preview: no evidence for this revision";
  return `Preview ${preview.versionId} at ${shortSha(row.headSha)}: smoke ${preview.smoke}`;
}

export function describeIssue(row: PullRequestRow): string {
  if (row.issueIdentifier === null) return "Issue: none named";
  return row.issueStatus === null
    ? `Issue: ${row.issueIdentifier} (not verified in Linear)`
    : `Issue: ${row.issueIdentifier} (${row.issueStatus})`;
}

export type PullRequestLines = {
  freshness: string;
  isStale: boolean;
  banner: string | null;
  rows: {
    heading: string;
    url: string;
    details: string[];
  }[];
};

export function describePullRequests(
  view: PullRequestView,
  cloudflare: CloudflareView,
  now: number,
): PullRequestLines {
  const age = describeAge(view.observedAt, now);
  return {
    freshness:
      view.observedAt === null
        ? "Not read yet"
        : `${view.isBackedOff ? "Snapshot" : "Observed"} ${age.text}`,
    isStale: age.isStale || view.isBackedOff,
    banner: view.message,
    rows: view.rows.map((row) => ({
      heading: `#${String(row.number)} ${row.isDraft ? "(draft) " : ""}${row.title}`,
      url: row.url,
      details: [
        describeIssue(row),
        describeChecks(row),
        describeThreads(row),
        describePreview(row, cloudflare),
      ],
    })),
  };
}
