// Progress for a test run, drawn in the Bash call's ToolProgress row.
//
// What the engine gives a mod: ToolProgress carries only `tool_use_id`, `kind: "background_hint"`
// and the pill's `hint`. No running Bash call's output reaches a mod (`ToolUse.output` is empty
// until the call ends, a `tool.call` hook answers when it ends, and `process.spawn` streams only a
// mod's own children). So the row says which runner is going and for how long; the counts come from
// `parseProgress`, which reads whatever output text a feed hands `notePiece`, and from the finished
// result. Re-running the command to get a stream would change what the tool does, so it is not done.
import type { PluginOptions, Register } from "claude-code";

const runners: readonly { name: string; matches: RegExp }[] = [
  {
    name: "Vitest",
    matches: /(^|[\s;&|(])(vitest|pnpm (run |exec )?(test|vitest))(\s|$)/,
  },
  {
    name: "Playwright",
    matches:
      /(^|[\s;&|(])(playwright test|pnpm (run |exec )?(test:end-to-end|playwright))(\s|$|:)/,
  },
  { name: "Plugin tests", matches: /(^|[\s;&|(])claude plugin test(\s|$)/ },
];

/** The runner a command line starts, or null. */
export function runnerOf(command: string): string | null {
  return runners.find((runner) => runner.matches.test(command))?.name ?? null;
}

export type Progress = { passed: number; failed: number; total: number | null };

const escape = String.fromCharCode(27);
const colorCodes = new RegExp(`${escape}\\[[0-9;]*m`, "g");

function sum(text: string, pattern: RegExp): number {
  let count = 0;
  for (const match of text.matchAll(pattern)) count += Number(match[1]);
  return count;
}

/**
 * Counts from the text so far. A summary ("Tests  1 failed | 11 passed (12)", "5 passed", a bare
 * "123 pass") wins; before it, Playwright's list lines (a tick or a cross, then a number) and
 * its "[3/40]" counter give a running count. Null when nothing countable has been printed.
 */
export function parseProgress(output: string): Progress | null {
  const text = output.replace(colorCodes, "");
  const summary = /^\s*Tests\s+(.+)$/m.exec(text)?.[1] ?? text;
  const passed =
    sum(summary, /(\d+)\s+passed\b/gi) +
    sum(summary, /^\s*(\d+)\s+pass\s*$/gim);
  const failed =
    sum(summary, /(\d+)\s+failed\b/gi) +
    sum(summary, /^\s*(\d+)\s+fail\s*$/gim);
  const total = /\((\d+)\)\s*$/m.exec(summary)?.[1];
  if (passed + failed > 0) {
    return {
      passed,
      failed,
      total: total === undefined ? null : Number(total),
    };
  }
  const ticks = (text.match(/^\s*✓\s+\d+\s/gm) ?? []).length;
  const crosses = (text.match(/^\s*[✘✗x]\s+\d+\s/gm) ?? []).length;
  const counter = [...text.matchAll(/\[(\d+)\/(\d+)\]/g)].pop();
  if (ticks + crosses === 0 && counter === undefined) return null;
  return {
    passed: ticks,
    failed: crosses,
    total: counter === undefined ? null : Number(counter[2]),
  };
}

export function progressLine(
  runner: string,
  progress: Progress | null,
  seconds: number,
): string {
  const parts = [`${runner} running · ${String(seconds)}s`];
  if (progress !== null) {
    const done = progress.passed + progress.failed;
    parts.push(`${String(progress.passed)} passed`);
    if (progress.failed > 0) parts.push(`${String(progress.failed)} failed`);
    if (progress.total !== null) parts.push(`of ${String(progress.total)}`);
    else if (done === 0) parts.pop();
  }
  return parts.join(" · ");
}

export type Run = { runner: string; startedAt: number; text: string };

/** Output kept per running call; the tail is enough for a count and bounded. */
const maximumCharacters = 20000;

export type RunTracker = {
  start: (id: string, runner: string, now: number) => void;
  notePiece: (id: string, text: string) => void;
  finish: (id: string) => void;
  get: (id: string) => Run | undefined;
};

export function createRunTracker(): RunTracker {
  const runs = new Map<string, Run>();
  return {
    start: (id, runner, now) => {
      runs.set(id, { runner, startedAt: now, text: "" });
    },
    notePiece: (id, text) => {
      const run = runs.get(id);
      if (run !== undefined)
        run.text = (run.text + text).slice(-maximumCharacters);
    },
    finish: (id) => {
      runs.delete(id);
    },
    get: (id) => runs.get(id),
  };
}

export function registerTestProgress(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  const tracker = createRunTracker();
  let ticker: { cancel: () => void } | null = null;
  let active = 0;

  on("tool.call", { tool: "Bash" }, async ($, e, next) => {
    const runner = typeof e.command === "string" ? runnerOf(e.command) : null;
    if (runner === null) return next(e);
    tracker.start(e.tool_use_id, runner, await $.clock.now());
    // The pill's seconds need a redraw each second while any run is going.
    active += 1;
    ticker ??= $.clock.every(1000, () => {
      $.ui.invalidate("ui.render");
    });
    try {
      return await next(e);
    } finally {
      tracker.finish(e.tool_use_id);
      active -= 1;
      if (active === 0) {
        ticker?.cancel();
        ticker = null;
      }
    }
  });

  on("ui.render", { component: "ToolProgress" }, async ($, e, next) => {
    const run = tracker.get(e.props.tool_use_id);
    if (run === undefined) return next(e);
    const seconds = Math.max(
      0,
      Math.floor(((await $.clock.now()) - run.startedAt) / 1000),
    );
    const line = progressLine(run.runner, parseProgress(run.text), seconds);
    const hint = e.props.hint === "" ? line : `${line} ${e.props.hint}`;
    return next({ ...e, props: { ...e.props, hint } });
  });
}
