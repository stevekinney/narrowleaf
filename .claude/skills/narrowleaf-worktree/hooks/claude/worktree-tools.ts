// Model-callable tools: the checkout's own dev server, as the pane sees it. Status only reads; start
// and stop go through runLocal, so the pane's busy flag and the CLI's refusal rules apply to the
// model exactly as they apply to a click.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import { currentCheckout, seedSelection } from "../../library/checkout";
import { refreshLinear, refreshLocal, runLocal } from "../../library/refresh";
import { createSources } from "../../library/sources";
import {
  readCheckout,
  readLinear,
  readLocal,
  readLocalBusy,
  readLocalResult,
} from "../../library/state";
import type { LocalActionName } from "../../types";
import { criteriaChecklist } from "./issue-text";

const PREFIX = "mcp__narrowleaf-worktree__";
const status = `${PREFIX}worktree_status`;
const start = `${PREFIX}worktree_start`;
const stop = `${PREFIX}worktree_stop`;

type Hooks = Parameters<Register>[0];
type Engine = EngineInterface;

function answer(text: string) {
  // A registered tool's output schema takes a string (or an array), not an object.
  return { result: text, content: [{ type: "text" as const, text }] };
}

async function describeIssue($: Engine): Promise<string[]> {
  const linear = await readLinear($);
  if (linear.selection === null)
    return ["Issue: none selected, and the branch names none."];
  const { identifier, origin } = linear.selection;
  const evidence = linear.evidence;
  const lines = [
    `Issue: ${identifier} (${origin === "selected" ? "chosen by the person" : "read from the branch name"}${linear.isVerified ? ", verified in Linear" : ", not verified in Linear"})`,
  ];
  if (evidence === null) {
    lines.push(
      linear.error ??
        "Linear has not been read yet; open the Linear tab in Details.",
    );
    return lines;
  }
  lines.push(
    `Title: ${evidence.title}`,
    `Linear status: ${evidence.status}`,
    "Acceptance criteria:",
    ...criteriaChecklist(evidence),
  );
  return lines;
}

async function statusText($: Engine, options: PluginOptions): Promise<string> {
  await refreshLocal($);
  await seedSelection($);
  // A read of Linear, never a write; it is skipped when the pane already holds the issue.
  const known = await readLinear($);
  if (known.selection !== null && known.evidence === null) {
    await refreshLinear($, createSources($, options));
  }
  const checkout = await readCheckout($);
  const observation = await readLocal($);
  const lines = [
    `Checkout: ${checkout?.root ?? "unknown"} on ${checkout?.branch ?? "no branch"}`,
  ];
  if (observation === null) {
    lines.push("Dev server: not read yet.");
  } else {
    const { status: server } = observation;
    lines.push(
      `Dev server: ${server.state}${server.reason === undefined ? "" : ` (${server.reason})`}`,
    );
    if (server.httpsUrl !== undefined)
      lines.push(`HTTPS URL: ${server.httpsUrl}`);
    if (server.loopbackUrl !== undefined)
      lines.push(`Loopback URL: ${server.loopbackUrl}`);
  }
  return [...lines, ...(await describeIssue($))].join("\n");
}

async function runAction($: Engine, action: LocalActionName): Promise<string> {
  if ((await currentCheckout($)) === null)
    return "Not run: the session is not in a Git checkout.";
  const busy = await readLocalBusy($);
  if (busy !== null)
    return `Not run: the pane is busy (${busy}). Try again in a moment.`;
  const before = await $.clock.now();
  await runLocal($, action);
  const result = await readLocalResult($);
  if (result === null || result.action !== action || result.at < before) {
    return "Not run: the checkout's dev server could not be asked.";
  }
  return `${action} ${result.isOk ? "succeeded" : "did not succeed"}:\n${result.output}`;
}

/** Called from the module's one session.start hook. */
export async function registerWorktreeToolsAtStart($: Engine): Promise<void> {
  await $.tool.register({
    name: "worktree_status",
    description:
      "Read this checkout's dev server state (stopped, starting, ready, failed and so on), its HTTPS and loopback URLs, and the Linear issue the person is working on with its acceptance criteria. Use it before starting or stopping the server, when you need the app's URL, or to learn what the current issue asks for. It changes nothing.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    isDeferred: false,
    isReadOnly: true,
    isConcurrencySafe: true,
    title: "Worktree status",
  });
  await $.tool.register({
    name: "worktree_start",
    description:
      "Start the dev server for this checkout only, through the repository's own worktree-dev CLI, and return what the CLI said. Use it when the app must be running to check a change in a browser. It is refused when the server is already running or another action is in flight; read worktree_status first.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    searchHint: "start this checkout's dev server",
    title: "Start worktree dev server",
  });
  await $.tool.register({
    name: "worktree_stop",
    description:
      "Stop this checkout's own dev server and nothing else: the CLI stops only the task and port this checkout started, never another worktree's server. Use it when you are done with the app or before changing configuration the server has already read. Return what the CLI said.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    searchHint: "stop this checkout's dev server",
    title: "Stop worktree dev server",
  });
}

export function registerWorktreeTools(on: Hooks, options: PluginOptions): void {
  on("tool.run", { tool: status }, async ($) =>
    answer(await statusText($, options)),
  );
  on("tool.run", { tool: start }, async ($) =>
    answer(await runAction($, "start")),
  );
  on("tool.run", { tool: stop }, async ($) =>
    answer(await runAction($, "stop")),
  );
}
