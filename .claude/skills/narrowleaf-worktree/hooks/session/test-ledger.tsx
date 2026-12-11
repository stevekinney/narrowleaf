// A ledger row in the conversation when a test run finishes in a Bash call: "Vitest: 144 passed,
// 0 failed · 1.0 s". The row is a notice the model never reads, named so it is read back and drawn
// by this mod. One per run: the tool call's id is on the row's data, and a run already on the
// ledger is skipped.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

export const rowName = "narrowleaf-worktree.testrun";

export type Run = {
  runner: "Vitest" | "Playwright" | "Tests";
  passed: number;
  failed: number;
  skipped: number;
  durationMilliseconds: number | null;
};

const escape = String.fromCharCode(27);
const colorCodes = new RegExp(`${escape}\\[[0-9;]*m`, "g");

const unitMilliseconds: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
};

function milliseconds(amount: string | undefined, unit: string | undefined) {
  const factor = unit === undefined ? undefined : unitMilliseconds[unit];
  if (amount === undefined || factor === undefined) return null;
  return Math.round(Number(amount) * factor);
}

function total(text: string, word: string): number {
  let count = 0;
  for (const match of text.matchAll(new RegExp(`(\\d+)\\s+${word}\\b`, "gi"))) {
    count += Number(match[1]);
  }
  return count;
}

const durationPattern = "([\\d.]+)\\s*(ms|s|m|h)";

/** What a finished run's output says, or null when it is not the summary of a runner. */
export function parseRun(output: string): Run | null {
  const text = output.replace(colorCodes, "");
  // Vitest: "Tests  1 failed | 143 passed (144)" beside "Test Files" and "Duration  1.01s (...)".
  const vitest = /^\s*Tests\s+(.+)$/m.exec(text);
  if (vitest?.[1] !== undefined && /^\s*Test Files\s/m.test(text)) {
    const duration = new RegExp(
      `^\\s*Duration\\s+${durationPattern}`,
      "m",
    ).exec(text);
    return {
      runner: "Vitest",
      passed: total(vitest[1], "passed"),
      failed: total(vitest[1], "failed"),
      skipped: total(vitest[1], "skipped") + total(vitest[1], "todo"),
      durationMilliseconds: milliseconds(duration?.[1], duration?.[2]),
    };
  }
  // Playwright: "5 passed (3.2s)", with "2 failed" and "1 skipped" lines of their own.
  const playwright = new RegExp(
    `^\\s*\\d+ passed \\(${durationPattern}\\)`,
    "m",
  ).exec(text);
  if (playwright !== null) {
    return {
      runner: "Playwright",
      passed: total(text, "passed"),
      failed: total(text, "failed"),
      skipped: total(text, "skipped"),
      durationMilliseconds: milliseconds(playwright[1], playwright[2]),
    };
  }
  // `claude plugin test` and `bun test`: "123 pass", "21 fail" and "Ran 144 tests ... [1.20s]".
  const ran = new RegExp(
    `^\\s*Ran \\d+ tests?.*\\[${durationPattern}\\]`,
    "m",
  ).exec(text);
  if (ran !== null) {
    return {
      runner: "Tests",
      passed: Number(/^\s*(\d+) pass\s*$/m.exec(text)?.[1] ?? 0),
      failed: Number(/^\s*(\d+) fail\s*$/m.exec(text)?.[1] ?? 0),
      skipped: Number(/^\s*(\d+) skip\s*$/m.exec(text)?.[1] ?? 0),
      durationMilliseconds: milliseconds(ran[1], ran[2]),
    };
  }
  return null;
}

function formatDuration(value: number): string {
  return value < 1000
    ? `${String(value)} ms`
    : `${(value / 1000).toFixed(1)} s`;
}

export function ledgerText(run: Run): string {
  const parts = [
    `${String(run.passed)} passed`,
    `${String(run.failed)} failed`,
  ];
  if (run.skipped > 0) parts.push(`${String(run.skipped)} skipped`);
  const counts = `${run.runner}: ${parts.join(", ")}`;
  return run.durationMilliseconds === null
    ? counts
    : `${counts} · ${formatDuration(run.durationMilliseconds)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What the call printed: the record's streams, else the text the model read. */
export function printedOutput(answer: {
  result?: unknown;
  text?: unknown;
}): string {
  const { result } = answer;
  if (isRecord(result)) {
    const streams = [result["stdout"], result["stderr"]].filter(
      (stream) => typeof stream === "string",
    );
    if (streams.length > 0) return streams.join("\n");
  }
  return typeof answer.text === "string" ? answer.text : "";
}

async function isOnLedger(
  $: EngineInterface,
  toolUseId: string,
): Promise<boolean> {
  const rows = await $.session.messages({ name: rowName });
  if ("deny" in rows) return false;
  return rows.some(
    (row) => isRecord(row.data) && row.data["toolUseId"] === toolUseId,
  );
}

type Pending = { run: Run; agentId: string | undefined };

// Runs seen at the tool call, waiting for the tool's own result row to be filed: the ledger line
// follows it. Keyed by the call's id.
const pending = new Map<string, Pending>();

export function pendingIds(): IterableIterator<string> {
  return pending.keys();
}

export function pendingCount(): number {
  return pending.size;
}

async function writeRow(
  $: EngineInterface,
  run: Run,
  toolUseId: string,
  agentId: string | undefined,
): Promise<void> {
  try {
    if (await isOnLedger($, toolUseId)) return;
    await $.session.append({
      message: {
        type: "system",
        name: "narrowleaf-worktree.testrun",
        content: [{ type: "text", text: ledgerText(run) }],
        data: { ...run, toolUseId },
      },
      ...(agentId === undefined ? {} : { agentId }),
    });
  } catch {
    // A notice that cannot be filed (a run no plugin may shape) is not worth failing a tool call.
  }
}

/** Files the row for each call whose result row has just been stored. Not awaited by the hook. */
export async function flushLedger(
  $: EngineInterface,
  toolUseIds: readonly string[],
): Promise<void> {
  for (const id of toolUseIds) {
    const waiting = pending.get(id);
    if (waiting === undefined) continue;
    pending.delete(id);
    await writeRow($, waiting.run, id, waiting.agentId);
  }
}

function resultIds(
  content: readonly { type: string; [field: string]: unknown }[],
) {
  const ids: string[] = [];
  for (const block of content) {
    const id = block["tool_use_id"];
    if (block.type === "tool_result" && typeof id === "string") ids.push(id);
  }
  return ids;
}

export function registerTestLedger(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on("tool.call", { tool: "Bash" }, async ($, e, next) => {
    const answer = await next(e);
    if (answer.deny !== undefined) return answer;
    const run = parseRun(printedOutput(answer));
    if (run !== null) pending.set(e.tool_use_id, { run, agentId: e.agentId });
    return answer;
  });

  // The tool's result row is stored by `next(e)`; the ledger line is appended after it. Appending
  // is not awaited: a row waits for the one before it, which is still in this hook's chain.
  on("session.append", { door: "tool-result" }, async ($, e, next) => {
    const stored = await next(e);
    const ids = resultIds(e.message.content);
    if (ids.some((id) => pending.has(id))) void flushLedger($, ids);
    return stored;
  });
}
