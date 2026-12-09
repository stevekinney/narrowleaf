// Every value the drawings read. A render hook only reads these; handlers and events write them.
// Each value has its own reader and writer because `claude plugin validate` follows a state read
// only where the atom is declared in the same file as the read.
import { atom, read, update } from "claude-code";
import type { EngineInterface } from "claude-code";

import type {
  CheckoutInfo,
  CloudflareView,
  ExplanationRecord,
  LinearView,
  LocalActionName,
  LocalActionResult,
  LocalObservation,
  PullRequestView,
  TabName,
} from "../types";

type Engine = EngineInterface;

// Change a shape tag when the fields of its value change: a reload then reads an older stored
// value as the initial one instead of drawing from fields that no longer match.
const checkoutAtom = atom(
  { plugin: "narrowleaf-worktree", key: "checkout" } as const,
  null,
  {
    shape: "checkout-1",
  },
);

const tabAtom = atom(
  { plugin: "narrowleaf-worktree", key: "tab" } as const,
  "local",
  {
    shape: "tab-1",
  },
);

const localAtom = atom(
  { plugin: "narrowleaf-worktree", key: "local" } as const,
  null,
  {
    shape: "local-1",
  },
);

const localBusyAtom = atom(
  { plugin: "narrowleaf-worktree", key: "localBusy" } as const,
  null,
  {
    shape: "local-busy-1",
  },
);

const localResultAtom = atom(
  { plugin: "narrowleaf-worktree", key: "localResult" } as const,
  null,
  {
    shape: "local-result-1",
  },
);

export const emptyLinear: LinearView = {
  selection: null,
  isVerified: false,
  evidence: null,
  observedAt: null,
  error: null,
  isLoading: false,
};

const linearAtom = atom(
  { plugin: "narrowleaf-worktree", key: "linear" } as const,
  emptyLinear,
  {
    shape: "linear-1",
  },
);

export const emptyCloudflare: CloudflareView = {
  status: "not-configured",
  missing: [],
  snapshot: null,
  observedAt: null,
  message: null,
  isLoading: false,
};

const cloudflareAtom = atom(
  { plugin: "narrowleaf-worktree", key: "cloudflare" } as const,
  emptyCloudflare,
  { shape: "cloudflare-1" },
);

export const emptyPullRequests: PullRequestView = {
  repository: null,
  rows: [],
  listEtag: null,
  observedAt: null,
  message: null,
  isBackedOff: false,
  isLoading: false,
};

const pullRequestsAtom = atom(
  { plugin: "narrowleaf-worktree", key: "pullRequests" } as const,
  emptyPullRequests,
  { shape: "pull-requests-1" },
);

const explanationsAtom = atom(
  { plugin: "narrowleaf-worktree", key: "explanations" } as const,
  [],
  {
    shape: "explanations-1",
  },
);

export function readCheckout($: Engine): Promise<CheckoutInfo | null> {
  return read($, checkoutAtom);
}

export function changeCheckout(
  $: Engine,
  change: (value: CheckoutInfo | null) => CheckoutInfo | null,
): Promise<unknown> {
  return update($, checkoutAtom, change);
}

export function readTab($: Engine): Promise<TabName> {
  return read($, tabAtom);
}

export function changeTab(
  $: Engine,
  change: (value: TabName) => TabName,
): Promise<unknown> {
  return update($, tabAtom, change);
}

export function readLocal($: Engine): Promise<LocalObservation | null> {
  return read($, localAtom);
}

export function changeLocal(
  $: Engine,
  change: (value: LocalObservation | null) => LocalObservation | null,
): Promise<unknown> {
  return update($, localAtom, change);
}

export function readLocalBusy(
  $: Engine,
): Promise<LocalActionName | "refresh" | null> {
  return read($, localBusyAtom);
}

export function changeLocalBusy(
  $: Engine,
  change: (
    value: LocalActionName | "refresh" | null,
  ) => LocalActionName | "refresh" | null,
): Promise<unknown> {
  return update($, localBusyAtom, change);
}

export function readLocalResult($: Engine): Promise<LocalActionResult | null> {
  return read($, localResultAtom);
}

export function changeLocalResult(
  $: Engine,
  change: (value: LocalActionResult | null) => LocalActionResult | null,
): Promise<unknown> {
  return update($, localResultAtom, change);
}

export function readLinear($: Engine): Promise<LinearView> {
  return read($, linearAtom);
}

export function changeLinear(
  $: Engine,
  change: (value: LinearView) => LinearView,
): Promise<unknown> {
  return update($, linearAtom, change);
}

export function readCloudflare($: Engine): Promise<CloudflareView> {
  return read($, cloudflareAtom);
}

export function changeCloudflare(
  $: Engine,
  change: (value: CloudflareView) => CloudflareView,
): Promise<unknown> {
  return update($, cloudflareAtom, change);
}

export function readPullRequests($: Engine): Promise<PullRequestView> {
  return read($, pullRequestsAtom);
}

export function changePullRequests(
  $: Engine,
  change: (value: PullRequestView) => PullRequestView,
): Promise<unknown> {
  return update($, pullRequestsAtom, change);
}

export function readExplanations($: Engine): Promise<ExplanationRecord[]> {
  return read($, explanationsAtom);
}

export function changeExplanations(
  $: Engine,
  change: (value: ExplanationRecord[]) => ExplanationRecord[],
): Promise<unknown> {
  return update($, explanationsAtom, change);
}
