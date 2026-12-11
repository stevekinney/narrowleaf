// Keeps the selected Linear issue through a compaction, and remembers the selection per branch so
// a new session on the same branch starts with it.
import type {
  EngineInterface,
  PluginOptions,
  Register,
  SessionCompactInput,
  SessionCompactResult,
  SessionMessage,
} from "claude-code";

import { normalizeIdentifier } from "../../library/linear-evidence";
import { refreshCheckout } from "../../library/checkout";
import { readCheckout, readLinear } from "../../library/state";
import type { LinearView } from "../../types";

type Engine = EngineInterface;
type On = Parameters<Register>[0];

const marker = "[narrowleaf-worktree: the issue this session is about]";

export const branchSelectionKey = (branch: string): string =>
  `narrowleaf-worktree:branch-selection:${branch}`;

export async function rememberSelection(
  $: Engine,
  branch: string,
  identifier: string,
): Promise<void> {
  const normalized = normalizeIdentifier(identifier);
  if (normalized === null) return;
  await $.store.set(branchSelectionKey(branch), normalized);
}

export async function rememberedSelection(
  $: Engine,
  branch: string,
): Promise<string | null> {
  const value = await $.store.get(branchSelectionKey(branch));
  return typeof value === "string" ? normalizeIdentifier(value) : null;
}

/** What survives: the identifier, and when Linear was read, its title, status and criteria. */
export function issueNote(view: LinearView): string | null {
  if (view.selection === null) return null;
  const { identifier } = view.selection;
  const evidence = view.evidence;
  if (evidence === null) return `${marker}\n${identifier}`;
  const criteria = evidence.criteria.map(
    (criterion) => `- [${criterion.isChecked ? "x" : " "}] ${criterion.text}`,
  );
  return [
    marker,
    `${evidence.identifier}: ${evidence.title}`,
    `Status: ${evidence.status}`,
    ...(criteria.length === 0 ? [] : ["Acceptance criteria:", ...criteria]),
  ].join("\n");
}

type NextCompact = (
  event: SessionCompactInput,
) => Promise<SessionCompactResult>;

/** The body of the `session.compact` hook, exported so register.tsx can combine it with others. */
export async function keepIssueThroughCompaction(
  $: Engine,
  event: SessionCompactInput,
  next: NextCompact,
): Promise<SessionCompactResult> {
  const view = await readLinear($);
  const note = event.trigger === "precompute" ? null : issueNote(view);
  if (note === null) return await next(event);
  const checkout = (await readCheckout($)) ?? (await refreshCheckout($));
  if (view.selection?.origin === "selected" && checkout?.branch) {
    await rememberSelection($, checkout.branch, view.selection.identifier);
  }
  const instructions = `${event.instructions ?? ""}\nKeep this issue, its status and criteria:\n${note}`;
  const done = await next({ ...event, instructions: instructions.trim() });
  if (done.messages === undefined) return done;
  const kept = done.messages.filter(
    (message) => !message.text.startsWith(marker),
  );
  const added: SessionMessage = { role: "user", text: note, toolUses: [] };
  return { ...done, messages: [...kept, added] };
}

export function registerIssueThroughCompaction(
  on: On,
  _options: PluginOptions,
): void {
  // Matched, so the unmatched `session.compact` slot stays free; `precompute` installs nothing.
  for (const trigger of ["manual", "auto", "plugin"] as const) {
    on("session.compact", { trigger }, ($, event, next) =>
      keepIssueThroughCompaction($, event, next),
    );
  }
}
