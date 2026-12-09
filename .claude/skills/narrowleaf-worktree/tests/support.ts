// What the Details pane tests share: a scripted host beneath the mod, and the pane's address.
import type { On } from "claude-code";
import { mock } from "claude-code/testing";

export const root = "/work/narrowleaf";
export const startedAt = Date.parse("2026-12-09T12:00:05.000Z");

export const PANE = {
  plugin: "narrowleaf-worktree",
  component: "Pane",
  requestId: "details",
  props: {
    title: "Details",
    isFocused: false,
    bodyColumns: 80,
    placement: "dock",
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const;

export const BAND = {
  plugin: "narrowleaf-worktree",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 60,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const;

export type Call = {
  argv: readonly string[];
  cwd: string | undefined;
  timeoutMs: number | undefined;
};
/** What a command printed, or `error` for one that could not start at all. */
export type Reply = {
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  error?: string;
};

type GitFacts = { top: string; branch: string; where: Where };

/** The git questions the mod asks of every checkout, answered when the script has no opinion. */
function gitReply(line: string, facts: GitFacts): Reply {
  const remote =
    facts.where.remote ?? "https://github.com/example/narrowleaf.git";
  const answers = new Map<string, string>([
    ["git rev-parse --show-toplevel", facts.top],
    ["git branch --show-current", facts.branch],
    ["git remote get-url origin", remote],
  ]);
  const answer = answers.get(line);
  return answer === undefined
    ? { exitCode: 127, stderr: `unscripted: ${line}` }
    : { stdout: `${answer}\n` };
}

type Where = {
  top?: string;
  sessionDirectory?: string;
  branch?: string;
  remote?: string;
};

/** Answers `process.run` from a script keyed by the command line, and remembers every call. */
export function scriptHost(
  on: On,
  script: (argv: readonly string[]) => Reply | undefined,
  where: Where = {},
) {
  const top = where.top ?? root;
  const branch = where.branch ?? "nl-84-local-tab";
  const calls: Call[] = [];
  const clock = mock.clock(on, { now: startedAt });
  mock.store(on);
  on("session.cwd", () => ({
    value: where.sessionDirectory ?? `${top}/applications`,
  }));
  on("process.run", (_, event) => {
    calls.push({
      argv: event.argv,
      cwd: event.init?.cwd,
      timeoutMs: event.init?.timeoutMs,
    });
    const reply =
      script(event.argv) ??
      gitReply(event.argv.join(" "), { top, branch, where });
    if (reply.error !== undefined) throw new Error(reply.error);
    return {
      value: {
        exitCode: reply.exitCode ?? 0,
        stdout: reply.stdout ?? "",
        stderr: reply.stderr ?? "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  return { calls, clock };
}

export function statusJson(fields: Record<string, unknown>): string {
  return JSON.stringify({
    checkoutPath: root,
    observedAt: "2026-12-09T12:00:00.000Z",
    ...fields,
  });
}

export const statusCommand = "node scripts/worktree-dev.ts status --json";
