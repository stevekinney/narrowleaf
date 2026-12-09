// Runs the checkout's own CLI. Called from events and presses, never from a render hook.
import type { EngineInterface } from "claude-code";

import type {
  CheckoutInfo,
  LocalActionName,
  LocalActionResult,
  LocalObservation,
} from "../types";
import { redact } from "./explanations";
import {
  boundOutput,
  parseStatusOutput,
  unavailableObservation,
} from "./local-status";

export const cliPath = "scripts/worktree-dev.ts";

const statusTimeoutMilliseconds = 30_000;
// Stop waits up to 5 s for the task and 10 s for the route, then sweeps the port.
const stopTimeoutMilliseconds = 60_000;
const quickTimeoutMilliseconds = 30_000;

type Engine = EngineInterface;

async function git(
  $: Engine,
  directory: string,
  parameters: readonly string[],
): Promise<string | null> {
  try {
    const result = await $.process.run(["git", ...parameters], {
      cwd: directory,
      timeoutMs: 10_000,
    });
    const text = result.stdout.trim();
    return result.exitCode === 0 && text !== "" ? text : null;
  } catch {
    return null;
  }
}

/**
 * The checkout the session works in, not the one the plugin was loaded from: Desktop can load the
 * mod from the main checkout while the session runs in a worktree.
 */
export async function resolveCheckout($: Engine): Promise<CheckoutInfo | null> {
  const directory = await $.session.cwd();
  const root = await git($, directory, ["rev-parse", "--show-toplevel"]);
  if (root === null) return null;
  return {
    root,
    branch: await git($, root, ["branch", "--show-current"]),
    remote: await git($, root, ["remote", "get-url", "origin"]),
  };
}

export function cliArguments(
  action: LocalActionName | "status",
): readonly string[] {
  // Never `--wait` from a press: it would hold the pane for the whole startup window.
  return action === "status"
    ? ["node", cliPath, "status", "--json"]
    : ["node", cliPath, action];
}

export async function observeLocal(
  $: Engine,
  root: string,
): Promise<LocalObservation> {
  const now = await $.clock.now();
  try {
    const result = await $.process.run(cliArguments("status"), {
      cwd: root,
      timeoutMs: statusTimeoutMilliseconds,
    });
    const observation = parseStatusOutput(result.stdout, root, now);
    if (observation.isFromCli || result.stderr.trim() === "")
      return observation;
    const reason = firstLine(result.stderr);
    return unavailableObservation(
      root,
      `${observation.status.reason ?? "Status is unreadable."} ${reason}`.trim(),
      now,
    );
  } catch (error) {
    return unavailableObservation(
      root,
      `The status command did not run: ${messageOf(error)}`,
      now,
    );
  }
}

export async function runLocalAction(
  $: Engine,
  root: string,
  action: LocalActionName,
): Promise<LocalActionResult> {
  const at = await $.clock.now();
  const timeoutMs =
    action === "stop" ? stopTimeoutMilliseconds : quickTimeoutMilliseconds;
  try {
    const result = await $.process.run(cliArguments(action), {
      cwd: root,
      timeoutMs,
    });
    const printed = result.exitCode === 0 ? result.stdout : result.stderr;
    return {
      action,
      at,
      isOk: result.exitCode === 0,
      // Redact the whole output first: cutting it to its tail could drop a secret's label and keep
      // its value, which nothing could recognize afterwards.
      output: boundOutput(
        redact(printed.trim() === "" ? result.stdout : printed),
      ),
    };
  } catch (error) {
    return {
      action,
      at,
      isOk: false,
      output: boundOutput(redact(messageOf(error))),
    };
  }
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
