// `/narrowleaf start|stop|status|logs|issue NL-84|open`. The existing command only opens the pane;
// this answers the words after it. `null` means "no arguments: open the pane as today".
import type { EngineInterface, On, PluginOptions } from "claude-code";

import { normalizeIdentifier } from "../../library/linear-evidence";
import { describeLocal } from "../../library/local-status";
import { refreshLocal, runLocal, selectIssue } from "../../library/refresh";
import { createSources } from "../../library/sources";
import { readLinear, readLocal, readLocalResult } from "../../library/state";

type Engine = EngineInterface;

export const subcommands = [
  { name: "start", description: "Start this checkout's dev server" },
  { name: "stop", description: "Stop this checkout's dev server" },
  { name: "status", description: "Say what the dev server is doing" },
  { name: "logs", description: "Show the dev server's recent logs" },
  { name: "issue", description: "Select a Linear issue, such as NL-84" },
  { name: "open", description: "Open the Details pane" },
] as const;

const usage = `Usage: /narrowleaf [${subcommands.map((entry) => entry.name).join("|")}]`;

async function localText($: Engine): Promise<string> {
  const observation = await readLocal($);
  return observation === null
    ? "Local has not been read yet."
    : describeLocal(observation).join("\n");
}

async function action(
  $: Engine,
  which: "start" | "stop" | "logs",
): Promise<string> {
  await runLocal($, which);
  const result = await readLocalResult($);
  // A refused or busy action leaves no result for this action: say the state instead.
  if (result === null || result.action !== which) return await localText($);
  return result.output.trim() === ""
    ? `${which}: ${result.isOk ? "done" : "failed"}.`
    : result.output;
}

async function issue(
  $: Engine,
  argumentsText: string,
  options: PluginOptions,
): Promise<string> {
  if (normalizeIdentifier(argumentsText) === null) {
    return `"${argumentsText}" is not an issue identifier like NL-84.`;
  }
  const problem = await selectIssue(
    $,
    argumentsText,
    createSources($, options),
  );
  if (problem !== null) return problem;
  const view = await readLinear($);
  if (view.error !== null) return view.error;
  const evidence = view.evidence;
  if (evidence === null) return "Linear returned nothing for that issue.";
  const verified = view.isVerified ? "" : " (unverified)";
  return `${evidence.identifier} ${evidence.title} (${evidence.status})${verified}\n${evidence.url}`;
}

export async function handleNarrowleafArguments(
  $: Engine,
  argumentsText: string,
  options: PluginOptions,
): Promise<{ text: string } | null> {
  const trimmed = argumentsText.trim();
  const [word = "", ...rest] = trimmed.split(/\s+/);
  const command = word.toLowerCase();
  if (trimmed === "" || command === "open") return null;
  if (command === "start" || command === "stop" || command === "logs") {
    return { text: await action($, command) };
  }
  if (command === "status") {
    await refreshLocal($);
    return { text: await localText($) };
  }
  if (command === "issue") {
    const text = rest.join(" ");
    return { text: await issue($, text, options) };
  }
  return { text: `Unknown subcommand "${word}". ${usage}` };
}

/**
 * Completes the subcommand name in the prompt box while `/narrowleaf ` is being typed, and shows
 * the names as the command's argument hint in the slash menu.
 */
export function registerNarrowleafAutocomplete(
  on: On,
  _options: PluginOptions,
): void {
  on("prompt.autocomplete", async (_$, event, next) => {
    const before = event.text.slice(0, event.start);
    const result = await next(event);
    if (!/^\s*\/narrowleaf\s+$/.test(before)) return result;
    const typed = event.token.toLowerCase();
    const rows = subcommands
      .filter((entry) => entry.name.startsWith(typed))
      .map((entry) => ({
        text: entry.name,
        label: entry.name,
        description: entry.description,
      }));
    return { suggestions: [...result.suggestions, ...rows] };
  });

  on("command.describe", { command: "narrowleaf" }, (_$, event, next) =>
    next({
      ...event,
      argumentHint: `[${subcommands.map((entry) => entry.name).join("|")}]`,
    }),
  );
}
