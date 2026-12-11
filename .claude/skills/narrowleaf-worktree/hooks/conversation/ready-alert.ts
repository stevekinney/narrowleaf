// Tells the person, without a glance at the band, when this checkout's dev server comes up or goes
// down: a toast, and a short chime when it comes up. It hears the mod's own writes of the Local
// reading, so it fires on the change and not on every refresh that finds the same state.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import type { LocalObservation } from "../../types";

export const chime = "assets/ready-chime.wav";

const maximumReasonCharacters = 80;

export type Alert = { text: string; isChime: boolean };

function addressOf(observation: LocalObservation): string | null {
  return observation.status.httpsUrl ?? observation.status.loopbackUrl ?? null;
}

/**
 * What a change from `previous` to `next` deserves, or null. A first reading (no previous) is a
 * baseline, not a change: a session that opens beside a running server stays quiet.
 */
export function alertFor(
  previous: LocalObservation | null | undefined,
  next: LocalObservation | null,
): Alert | null {
  if (previous === null || previous === undefined || next === null) return null;
  const before = previous.status.state;
  const after = next.status.state;
  if (before === after) return null;
  if (after === "ready") {
    const address = addressOf(next);
    return {
      text:
        address === null ? "Dev server ready" : `Dev server ready · ${address}`,
      isChime: true,
    };
  }
  if (before === "ready" && (after === "failed" || after === "unavailable")) {
    const reason = next.status.reason?.trim().slice(0, maximumReasonCharacters);
    return {
      text: `Dev server ${after}${reason ? ` · ${reason}` : ""}`,
      isChime: false,
    };
  }
  return null;
}

/**
 * Toasts and chimes for one change of the Local reading. The `state.set` hook below calls it, and
 * code that writes the reading may call it directly where that hook is not heard.
 */
export async function announceLocalChange(
  $: EngineInterface,
  previous: LocalObservation | null | undefined,
  next: LocalObservation | null,
): Promise<void> {
  const alert = alertFor(previous, next);
  if (alert === null) return;
  $.ui.toast(alert.text);
  if (alert.isChime) {
    // Heard or not, the toast has shown: a terminal with no player rejects, and that is fine.
    await $.audio.play({ asset: chime }, { gain: 0.8 }).catch(() => undefined);
  }
}

export function registerReadyAlert(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on(
    "state.set",
    { plugin: "narrowleaf-worktree", key: "local" },
    async ($, e, next) => {
      const landed = await next(e);
      await announceLocalChange($, e.previous?.value, e.value.value);
      return landed;
    },
  );
}
