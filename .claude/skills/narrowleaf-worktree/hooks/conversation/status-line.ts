// Keeps one pinned line under the prompt current: the dev server's state, then the issue the
// checkout is about and what Linear says its status is, e.g. `● Ready · NL-84 Done`. The mod writes
// its own values through `$.state`, and a `state.set` hook hears each write, so nothing polls.
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import { readCheckout, readLinear, readLocal } from "../../library/state";
import type {
  CheckoutInfo,
  LinearView,
  LocalObservation,
  LocalState,
} from "../../types";

type Engine = EngineInterface;

export type StatusModel = {
  local: LocalObservation | null;
  linear: LinearView;
  checkout: CheckoutInfo | null;
};

const states: Record<LocalState, { glyph: string; label: string }> = {
  ready: { glyph: "●", label: "Ready" },
  starting: { glyph: "◐", label: "Starting" },
  queued: { glyph: "◐", label: "Queued" },
  paused: { glyph: "○", label: "Paused" },
  stopped: { glyph: "○", label: "Stopped" },
  failed: { glyph: "✕", label: "Failed" },
  unavailable: { glyph: "✕", label: "Unavailable" },
  external: { glyph: "◇", label: "External" },
};

function issuePart(model: StatusModel): string {
  const { selection, isVerified, evidence } = model.linear;
  if (selection === null) return model.checkout?.branch ?? "No issue";
  const identifier = isVerified
    ? selection.identifier
    : `${selection.identifier}?`;
  return evidence === null ? identifier : `${identifier} ${evidence.status}`;
}

/** The line to pin, or undefined when nothing has been read yet. */
export function statusText(model: StatusModel): string | undefined {
  if (model.local === null && model.checkout === null) return undefined;
  const local =
    model.local === null
      ? { glyph: "○", label: "Local not read" }
      : states[model.local.status.state];
  return `${local.glyph} ${local.label} · ${issuePart(model)}`;
}

// Kept only to skip a repeat; a reload that loses it pins the same line once more.
let pinned: string | undefined;

export async function pinStatusLine($: Engine): Promise<void> {
  const text = statusText({
    local: await readLocal($),
    linear: await readLinear($),
    checkout: await readCheckout($),
  });
  if (text === pinned) return;
  pinned = text;
  $.ui.status(text);
}

export function registerStatusLine(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  // No `session.start` hook: the engine refuses a second unmatched one in a module, and the
  // existing bootstrap writes the checkout and the Local reading as it starts, which pins the first
  // line. `pinStatusLine` is exported for a session.start hook that wants to pin without waiting.
  // The value has landed once `next` returns, so the read sees it.
  on(
    "state.set",
    { plugin: "narrowleaf-worktree", key: "local" },
    async ($, e, next) => {
      const landed = await next(e);
      await pinStatusLine($);
      return landed;
    },
  );
  on(
    "state.set",
    { plugin: "narrowleaf-worktree", key: "linear" },
    async ($, e, next) => {
      const landed = await next(e);
      await pinStatusLine($);
      return landed;
    },
  );
  on(
    "state.set",
    { plugin: "narrowleaf-worktree", key: "checkout" },
    async ($, e, next) => {
      const landed = await next(e);
      await pinStatusLine($);
      return landed;
    },
  );
}
