// A small card under a tool row, built on what this repository knows: how many tests a test run
// passed, and which decision record governs a file the model just edited or wrote.
import type { PluginOptions, Register } from "claude-code";

import { shellCommands } from "../../library/shell-command";

export type TestCounts = {
  passed: number;
  failed: number;
  skipped: number;
};

export type Card = { color: "success" | "error" | "subtle"; lines: string[] };

const testCommand =
  /^(vitest|playwright test|claude plugin test|pnpm (run |exec )?(test|vitest|playwright))( |:|$)/;

const escape = String.fromCharCode(27);
const colorCodes = new RegExp(`${escape}\\[[0-9;]*m`, "g");

/** True when one of the commands the text runs is a test runner of this repository. */
export function runsTests(command: string): boolean {
  return shellCommands(command).some((words) => {
    // `corepack pnpm run test` and `pnpm exec vitest` read the same once the launcher is dropped.
    const text = words
      .map((word) => word.text)
      .join(" ")
      .replace(/^corepack /, "");
    return testCommand.test(text);
  });
}

function total(text: string, label: RegExp): number {
  let count = 0;
  for (const match of text.matchAll(label)) count += Number(match[1]);
  return count;
}

const passedWord = /(\d+)\s+passed\b/gi;
const failedWord = /(\d+)\s+failed\b/gi;
const skippedWord = /(\d+)\s+(?:skipped|todo)\b/gi;
// `claude plugin test` and `bun test` print a bare "123 pass" and "21 fail".
const passWord = /^\s*(\d+)\s+pass\s*$/gim;
const failWord = /^\s*(\d+)\s+fail\s*$/gim;

/**
 * Counts from a runner's summary. Vitest prints "Tests  1 failed | 11 passed (12)" next to a line
 * for its files, which the line for the tests alone is chosen over; Playwright prints "2 failed"
 * and "5 passed (3.2s)" lines; `claude plugin test` prints "123 pass" and "21 fail".
 */
export function parseTestCounts(output: string): TestCounts | null {
  const text = output.replace(colorCodes, "");
  const vitest = /^\s*Tests\s+(.+)$/m.exec(text);
  const scope = vitest?.[1] ?? text;
  const counts = {
    passed: total(scope, passedWord) + total(scope, passWord),
    failed: total(scope, failedWord) + total(scope, failWord),
    skipped: total(scope, skippedWord),
  };
  return counts.passed + counts.failed + counts.skipped === 0 ? null : counts;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What a Bash row's result printed: its record's streams, or the text of an error. */
function printed(output: unknown): string {
  if (typeof output === "string") return output;
  if (!isRecord(output)) return "";
  const { stdout, stderr } = output;
  return [stdout, stderr].filter((s) => typeof s === "string").join("\n");
}

export function testCard(output: unknown, isErrored: boolean): Card | null {
  const counts = parseTestCounts(printed(output));
  if (counts === null) {
    return isErrored
      ? { color: "error", lines: ["✗ Tests failed; no counts in the output"] }
      : null;
  }
  const parts = [`${String(counts.passed)} passed`];
  if (counts.failed > 0) parts.push(`${String(counts.failed)} failed`);
  if (counts.skipped > 0) parts.push(`${String(counts.skipped)} skipped`);
  const isFailing = counts.failed > 0 || isErrored;
  return {
    color: isFailing ? "error" : "success",
    lines: [`${isFailing ? "✗" : "✓"} ${parts.join(" · ")}`],
  };
}

export type DecisionRecord = { number: string; title: string };

// Titles are the index's (documentation/decisions/README.md); a retitled record needs one edit here.
const records = {
  "0002": "React 19 and React Router 8 framework mode on one Cloudflare Worker",
  "0003": "Tailwind CSS 4 with shadcn components built on Base UI",
  "0004": "One SQLite Durable Object per person, plus one directory object",
  "0006": "Plain SQL on Durable Object storage, no ORM",
  "0017":
    "Schema changes run in a transaction, only add, and survive a Worker rollback",
  "0022": "Every change ships with the tests that prove it",
  "0041":
    "Worktrunk, Portless and Pueue compose the local worktree lifecycle; the branch names the address",
} as const;

type RecordNumber = keyof typeof records;

type Area = { matches: RegExp; numbers: readonly RecordNumber[] };

const areas: readonly Area[] = [
  { matches: /scripts\/worktree-dev/, numbers: ["0041"] },
  { matches: /packages\/storage\//, numbers: ["0006", "0017"] },
  { matches: /packages\/components\//, numbers: ["0003"] },
  {
    matches: /applications\/web\/.*(routes|middleware)/,
    numbers: ["0002", "0004"],
  },
  { matches: /applications\/web\//, numbers: ["0002"] },
  { matches: /(^|\/)tests\/|\.test\.tsx?$/, numbers: ["0022"] },
];

/** The records governing a file, each once, in the order the areas list them. */
export function recordsFor(path: string): DecisionRecord[] {
  const numbers = new Set<RecordNumber>();
  const matching = areas.filter((area) => area.matches.test(path));
  // A route is also under applications/web/: the narrower area already named 0002.
  for (const area of matching) {
    for (const number of area.numbers) numbers.add(number);
  }
  return [...numbers].map((number) => ({ number, title: records[number] }));
}

export function decisionCard(path: string): Card | null {
  const found = recordsFor(path);
  if (found.length === 0) return null;
  return {
    color: "subtle",
    lines: found.map((record) => `Decision ${record.number} · ${record.title}`),
  };
}

/** The card for one tool row, or null when it has none. */
export function cardFor(props: {
  tool: string;
  input: unknown;
  output?: unknown;
  isRunning: boolean;
  isErrored: boolean;
}): Card | null {
  const input = isRecord(props.input) ? props.input : {};
  if (props.tool === "Bash") {
    const { command } = input;
    const hasResult = !props.isRunning && props.output !== undefined;
    return typeof command === "string" && hasResult && runsTests(command)
      ? testCard(props.output, props.isErrored)
      : null;
  }
  if (props.tool === "Edit" || props.tool === "Write") {
    const path = input.file_path;
    return typeof path === "string" ? decisionCard(path) : null;
  }
  return null;
}

export function registerToolCards(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
    const card = cardFor(e.props);
    if (card === null) return next(e);
    const { Box, Text } = $.ui.resolve(e);
    const row = await next(e);
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={card.color}
        paddingX={1}
      >
        {row}
        {card.lines.map((line) => (
          <Text key={line} color={card.color}>
            {line}
          </Text>
        ))}
      </Box>
    );
  });
}
