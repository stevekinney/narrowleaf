// Seeds the mod's own state for the surface tests by answering `state.get` beneath the hooks.
import type { On } from "claude-code";

import { emptyLinear, emptyPullRequests } from "../library/state";
import type {
  CheckoutInfo,
  LinearView,
  LocalObservation,
  LocalState,
  PullRequestRow,
  PullRequestView,
} from "../types";

export type Seed = {
  checkout?: CheckoutInfo | null;
  local?: LocalObservation | null;
  linear?: LinearView;
  pullRequests?: PullRequestView;
};

export function localIn(
  state: LocalState,
  httpsUrl?: string,
): LocalObservation {
  return {
    isFromCli: true,
    receivedAt: 0,
    status: { checkoutPath: "/w", state, observedAt: "t", httpsUrl },
  };
}

export const selected: LinearView = {
  ...emptyLinear,
  selection: { identifier: "NL-84", origin: "branch" },
};

export function pullRequest(
  state: "passing" | "failing",
  issueIdentifier: string | null,
): PullRequestRow {
  return {
    number: 7,
    title: "t",
    url: "https://github.com/example/narrowleaf/pull/7",
    headRef: "nl-84",
    headSha: "abc",
    isDraft: false,
    checks: {
      headSha: "abc",
      state,
      failing: state === "failing" ? ["ci"] : [],
    },
    unresolvedThreads: 0,
    isThreadCountComplete: true,
    readError: null,
    issueIdentifier,
    issueStatus: null,
  };
}

export function seedState(on: On, seed: Seed): void {
  const values: Record<string, unknown> = {
    checkout: seed.checkout ?? null,
    local: seed.local ?? null,
    linear: seed.linear ?? emptyLinear,
    pullRequests: seed.pullRequests ?? emptyPullRequests,
  };
  // The atoms store their value beside the shape tag they were declared with (library/state.ts).
  const shapes: Record<string, string> = {
    checkout: "checkout-1",
    local: "local-1",
    linear: "linear-1",
    pullRequests: "pull-requests-1",
  };
  const answer = (_: unknown, event: { key: string }) =>
    event.key in values
      ? {
          value: {
            value: { shape: shapes[event.key], value: values[event.key] },
            version: 1,
          },
        }
      : undefined;
  on("state.get", answer as never);
}
