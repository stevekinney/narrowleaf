// Reads pull requests through the `gh` CLI, read-only. Every call is a GET or a GraphQL query.
import type { EngineInterface, ProcessRunResult } from "claude-code";

import type { CheckRollup } from "../types";
import { messageOf } from "./local-commands";
import {
  addThreadPage,
  parseHttpResponse,
  parsePullList,
  parseThreadPage,
  rollupChecks,
  type HttpResponse,
  type PullListItem,
} from "./pull-requests";

type Engine = EngineInterface;

export type ListResult =
  | { kind: "ok"; items: PullListItem[]; etag: string | null; hasMore: boolean }
  | { kind: "not-modified"; etag: string | null }
  | { kind: "backoff"; reason: string }
  | { kind: "error"; reason: string };

export type ThreadCount = { unresolved: number; isComplete: boolean };

export type GitHubSource = {
  listOpen(repository: string, etag: string | null): Promise<ListResult>;
  /** A rollup for that commit, `throttled`, or the reason it could not be read. */
  checks(repository: string, headSha: string): Promise<CheckRollup | string>;
  /** A count, `throttled`, or the reason it could not be read. */
  threads(repository: string, number: number): Promise<ThreadCount | string>;
};

const maximumListed = 50;
const maximumThreadPages = 10;
const timeoutMs = 30_000;
const throttled = "throttled";
const threadQuery =
  "query($o:String!,$n:String!,$num:Int!,$after:String){repository(owner:$o,name:$n){pullRequest(number:$num){reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{isResolved}}}}}";

type Run = (argv: readonly string[]) => Promise<ProcessRunResult>;

function isRateLimit(text: string): boolean {
  return /rate limit|abuse|secondary|HTTP 429/i.test(text);
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}

function isThrottledResponse(
  response: HttpResponse | null,
  stderr: string,
): boolean {
  if (response?.status === 403 || response?.status === 429) return true;
  return isRateLimit(`${stderr} ${response?.body ?? ""}`);
}

function okList(response: HttpResponse): ListResult {
  const items = parsePullList(response.body);
  if (items === null) {
    return {
      kind: "error",
      reason: "GitHub answered with a list this mod cannot read.",
    };
  }
  return {
    kind: "ok",
    items,
    etag: response.etag,
    hasMore: response.hasNextPage,
  };
}

function listFrom(response: HttpResponse | null, stderr: string): ListResult {
  if (response?.status === 200) return okList(response);
  if (isThrottledResponse(response, stderr)) {
    return {
      kind: "backoff",
      reason: "GitHub is throttling this client; showing the last snapshot.",
    };
  }
  return {
    kind: "error",
    reason: firstLine(stderr) || "gh could not list pull requests.",
  };
}

async function listOpen(
  run: Run,
  repository: string,
  etag: string | null,
): Promise<ListResult> {
  const conditional = etag === null ? [] : ["-H", `If-None-Match: ${etag}`];
  const path = `repos/${repository}/pulls?state=open&per_page=${String(maximumListed)}`;
  try {
    const result = await run(["api", "-i", ...conditional, path]);
    const response = parseHttpResponse(result.stdout);
    // A 304 makes gh exit 1 but still print the headers, so the status line decides.
    if (response?.status === 304) {
      return { kind: "not-modified", etag: response.etag ?? etag };
    }
    return listFrom(response, result.stderr);
  } catch (error) {
    return { kind: "error", reason: messageOf(error) };
  }
}

async function checks(
  run: Run,
  repository: string,
  headSha: string,
): Promise<CheckRollup | string> {
  if (!/^[A-Za-z0-9._-]{4,64}$/.test(headSha))
    return "The head is not a commit.";
  try {
    const result = await run([
      "api",
      `repos/${repository}/commits/${headSha}/check-runs?per_page=100`,
    ]);
    if (result.exitCode !== 0) {
      if (isRateLimit(result.stderr)) return throttled;
      return firstLine(result.stderr) || "Checks could not be read.";
    }
    return rollupChecks(result.stdout, headSha) ?? "Checks could not be read.";
  } catch (error) {
    return messageOf(error);
  }
}

type ThreadRequest = { repository: string; number: number };

async function threadPage(
  run: Run,
  request: ThreadRequest,
  cursor: string | null,
) {
  const [owner, name] = request.repository.split("/");
  const after = cursor === null ? [] : ["-f", `after=${cursor}`];
  const result = await run([
    "api",
    "graphql",
    "-f",
    `query=${threadQuery}`,
    "-f",
    `o=${owner ?? ""}`,
    "-f",
    `n=${name ?? ""}`,
    "-F",
    `num=${String(request.number)}`,
    ...after,
  ]);
  const page = result.exitCode === 0 ? parseThreadPage(result.stdout) : null;
  return { page, stderr: result.stderr };
}

async function threads(
  run: Run,
  request: ThreadRequest,
): Promise<ThreadCount | string> {
  let total: ThreadCount = { unresolved: 0, isComplete: false };
  let cursor: string | null = null;
  for (let count = 0; count < maximumThreadPages; count += 1) {
    try {
      const { page, stderr } = await threadPage(run, request, cursor);
      if (page === null) {
        return isRateLimit(stderr)
          ? throttled
          : "Review threads could not be read.";
      }
      total = addThreadPage(total, page);
      if (total.isComplete) return total;
      cursor = page.endCursor;
    } catch (error) {
      return messageOf(error);
    }
  }
  // Pages remain: the count is not final, and says so.
  return total;
}

export function createGhSource($: Engine, root: string): GitHubSource {
  const run: Run = (argv) =>
    $.process.run(["gh", ...argv], { cwd: root, timeoutMs });
  return {
    listOpen: (repository, etag) => listOpen(run, repository, etag),
    checks: (repository, headSha) => checks(run, repository, headSha),
    threads: (repository, number) => threads(run, { repository, number }),
  };
}
