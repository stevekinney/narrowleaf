// The one-row band above the prompt: the issue and one relevant condition, sized to the width.
import type { LinearView, LocalObservation, LocalState } from "../types";
import { describeAge } from "./freshness";
import { headlineFor } from "./local-status";

export type BandModel = {
  local: LocalObservation | null;
  linear: LinearView;
  /** The clock now, so an old reading says so. Absent in a model that has no clock. */
  now?: number;
};

/** A reading older than this is dated in the band, because nothing refreshes it in between. */
export const bandStaleAfterMilliseconds = 60_000;

function oldBy(milliseconds: number): string {
  const minutes = Math.round(milliseconds / 60_000);
  return minutes < 60
    ? `${String(minutes)} min`
    : `${String(Math.round(minutes / 60))} h`;
}

function localCondition(model: BandModel, state: LocalState): string {
  const headline = `Local ${headlineFor(state).toLowerCase()}`;
  const { local, now } = model;
  if (local === null || now === undefined) return headline;
  const age = describeAge(local.receivedAt, now, bandStaleAfterMilliseconds);
  return age.isStale
    ? `${headline} (${oldBy(now - local.receivedAt)} old)`
    : headline;
}

/** The condition most worth a glance: trouble first, then blockers, then the server. */
export function relevantCondition(model: BandModel): string {
  const { local, linear } = model;
  const state = local?.status.state ?? null;
  if (state === "failed" || state === "unavailable" || state === "starting") {
    return localCondition(model, state);
  }
  const openBlockers =
    linear.evidence?.blockers.filter((blocker) => blocker.isOpen).length ?? 0;
  if (openBlockers > 0) {
    return `blocked by ${String(openBlockers)}`;
  }
  if (state === null) return "Local not read yet";
  return localCondition(model, state);
}

function issueLabel(linear: LinearView): string {
  const identifier = linear.selection?.identifier;
  if (identifier === undefined) return "No issue";
  return linear.isVerified ? identifier : `${identifier}?`;
}

/** The widest text that fits `columns`, dropping detail before dropping the condition. */
export function bandText(model: BandModel, columns: number): string {
  const issue = issueLabel(model.linear);
  const condition = relevantCondition(model);
  const address = model.local?.status.httpsUrl;
  const candidates = [
    address === undefined ? null : `${issue} · ${condition} · ${address}`,
    `${issue} · ${condition}`,
    condition,
  ].filter((candidate): candidate is string => candidate !== null);
  const fit = candidates.find((candidate) => candidate.length <= columns);
  if (fit !== undefined) return fit;
  const narrowest = candidates[candidates.length - 1] ?? condition;
  return columns <= 1 ? "" : `${narrowest.slice(0, columns - 1)}…`;
}

/** The room the text may take once the Details button and its gap are set aside. */
export function textColumns(bodyColumns: number): number {
  const detailsButton = "Details".length + 4;
  return Math.max(0, bodyColumns - detailsButton - 1);
}
