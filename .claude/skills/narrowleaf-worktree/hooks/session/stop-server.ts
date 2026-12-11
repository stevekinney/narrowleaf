// When the person leaves, stops this checkout's dev server if Pueue owns it and they asked for that
// (`stopServerOnExit`, off by default). One `session.end` hook for the whole group: it also stops
// the check polling. Nothing can be asked at that moment: the exit's whole chain shares one short
// bound (1.5 s), and the person is already leaving.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import { runLocal } from "../../library/refresh";
import { availableActions } from "../../library/local-status";
import { readLocal } from "../../library/state";
import { stopCheckPolling } from "./poll-checks";

type Engine = EngineInterface;

// `clear` and `resume` keep the person here; `unload` only turns this mod off; `other` includes the
// engine restarting itself (/tui), which is not leaving.
const leavingReasons: readonly string[] = ["prompt_input_exit", "logout"];

export function isLeaving(reason: string): boolean {
  return leavingReasons.includes(reason);
}

/** The option is a boolean in the manifest; a stored string is read as written. */
export function wantsStop(options: PluginOptions): boolean {
  const value = options["stopServerOnExit"];
  return value === true || value === "true";
}

export async function stopServerOnExit(
  $: Engine,
  event: { reason: string },
  options: PluginOptions,
): Promise<boolean> {
  if (!wantsStop(options) || !isLeaving(event.reason)) return false;
  const observation = await readLocal($);
  if (observation === null) return false;
  // Only a server with a Pueue task counts as the mod's to stop; the CLI checks ownership again.
  if (!availableActions(observation.status, null).stop.isEnabled) return false;
  await runLocal($, "stop");
  return true;
}

export function registerStopServer(
  on: Parameters<Register>[0],
  options: PluginOptions,
): void {
  on("session.end", async ($, event, next) => {
    stopCheckPolling();
    await stopServerOnExit($, event, options).catch(() => false);
    return next(event);
  });
}
