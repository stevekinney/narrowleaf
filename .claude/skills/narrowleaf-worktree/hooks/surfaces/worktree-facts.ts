// What the surface hooks read: Local, the selected issue and the pull requests, from the mod's own
// state. Reading never starts a provider call: a value that was never read says so.
import type { EngineInterface } from "claude-code";

import {
  readCheckout,
  readLinear,
  readLocal,
  readPullRequests,
} from "../../library/state";
import type {
  CheckoutInfo,
  LinearView,
  LocalObservation,
  PullRequestView,
} from "../../types";

export type WorktreeFacts = {
  checkout: CheckoutInfo | null;
  local: LocalObservation | null;
  linear: LinearView;
  pullRequests: PullRequestView;
};

export async function readFacts($: EngineInterface): Promise<WorktreeFacts> {
  return {
    checkout: await readCheckout($),
    local: await readLocal($),
    linear: await readLinear($),
    pullRequests: await readPullRequests($),
  };
}

/** The identifier of the selected issue, or null. */
export function selectedIssue(linear: LinearView): string | null {
  return linear.selection?.identifier ?? null;
}

/** The selected issue's pull request has failing checks. */
export function hasFailingChecks(facts: WorktreeFacts): boolean {
  const identifier = selectedIssue(facts.linear);
  if (identifier === null) return false;
  return facts.pullRequests.rows.some(
    (row) =>
      row.issueIdentifier === identifier && row.checks?.state === "failing",
  );
}

export const issueUrl = (identifier: string): string =>
  `https://linear.app/lost-gradient/issue/${identifier}`;
