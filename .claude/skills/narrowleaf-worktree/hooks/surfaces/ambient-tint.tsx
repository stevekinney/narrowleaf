// A quiet tint along the top edge of the terminal's fullscreen layout: faintly green while Local is
// ready, faintly red while Local failed or is unavailable or the selected issue's checks fail.
// An `Underlay` is the fit: it needs no theme (a `Backdrop` is drawn only for a plugin that called
// `$.theme.set`, which replaces the whole look, and only on desktop and mobile). The engine does
// not raise an underlay under reduced motion or a screen reader, and the tint is static.
import type { PluginOptions, Register } from "claude-code";

import {
  hasFailingChecks,
  readFacts,
  type WorktreeFacts,
} from "./worktree-facts";

export type Tint = "green" | "red" | null;

export const tintColors = { green: "#12301f", red: "#361616" } as const;

/** Red outranks green: a failing check on a running server is still trouble. */
export function tintFor(facts: WorktreeFacts): Tint {
  const state = facts.local?.status.state;
  if (state === "failed" || state === "unavailable") return "red";
  if (hasFailingChecks(facts)) return "red";
  return state === "ready" ? "green" : null;
}

export function registerAmbientTint(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  on("ui.render", { component: "Underlay" }, async ($, e, next) => {
    const tint = tintFor(await readFacts($));
    if (tint === null) return next(e);
    const { Box } = $.ui.resolve(e);
    return (
      <Box key={`tint-${tint}`} height={1} backgroundColor={tintColors[tint]} />
    );
  });
}
