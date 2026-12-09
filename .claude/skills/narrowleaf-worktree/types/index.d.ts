// The value types and the `$.state` contract of the narrowleaf-worktree mod.
// Everything here is plain JSON, because `$.state` and `$.store` keep JSON.

/** What `node scripts/worktree-dev.ts status --json` can say. Redeclared: a mod has no Node and imports nothing from scripts/. */
export type LocalState =
  | "stopped"
  | "queued"
  | "paused"
  | "starting"
  | "ready"
  | "failed"
  | "unavailable"
  | "external";

export type LocalStatus = {
  checkoutPath: string;
  state: LocalState;
  observedAt: string;
  taskId?: number;
  taskEnded?: true;
  httpsUrl?: string;
  loopbackUrl?: string;
  reason?: string;
};

/** One reading of the CLI. `isFromCli` is false when the mod itself had to say "unavailable". */
export type LocalObservation = {
  status: LocalStatus;
  isFromCli: boolean;
  receivedAt: number;
};

export type LocalActionName = "start" | "stop" | "logs";

export type LocalActionResult = {
  action: LocalActionName;
  isOk: boolean;
  output: string;
  at: number;
};

export type CheckoutInfo = {
  root: string;
  branch: string | null;
  remote: string | null;
};

export type TabName = "local" | "linear" | "cloudflare" | "pull-requests";

export type Blocker = {
  identifier: string;
  title: string;
  url: string | null;
  /** Null when the blocker could not be read: it then counts as open. */
  status: string | null;
  isOpen: boolean;
};

export type Criterion = { text: string; isChecked: boolean };

export type Grooming = {
  state: "groomed" | "pending" | "missing";
  /** The section's text, bounded. */
  text: string;
  /** The newest YYYY-MM-DD in the section, when there is one. */
  groomedOn: string | null;
  /** True when the issue changed after the grooming date. */
  isStale: boolean;
};

export type IssueEvidence = {
  identifier: string;
  title: string;
  url: string;
  status: string;
  gitBranchName: string | null;
  updatedAt: string;
  blockers: Blocker[];
  grooming: Grooming;
  criteria: Criterion[];
};

export type IssueSelection = {
  identifier: string;
  /** `branch` was read off the branch name; `selected` was typed by the person. */
  origin: "branch" | "selected";
};

export type LinearView = {
  selection: IssueSelection | null;
  /** True when Linear returned this issue and, for a branch-derived one, its branch name matches. */
  isVerified: boolean;
  evidence: IssueEvidence | null;
  observedAt: number | null;
  error: string | null;
  isLoading: boolean;
};

export type ServingVersion = {
  versionId: string;
  /** 0 to 100. */
  percentage: number;
  createdAt: string | null;
  /** The commit the version was built from, when the reader can say. */
  revision: string | null;
};

export type DeploymentRecord = {
  id: string;
  createdAt: string;
  result: "success" | "failure" | "unknown";
};

export type SmokeRecord = {
  environment: string;
  versionId: string;
  result: "pass" | "fail";
  at: string;
  source: string;
};

export type CloudflareSnapshot = {
  environment: string;
  worker: string;
  serving: ServingVersion[];
  deployments: DeploymentRecord[];
  smoke: SmokeRecord[];
};

export type CloudflareView = {
  /** `not-configured`: nothing is selected. `unwired`: selected, but this build has no reader. */
  status:
    | "not-configured"
    | "unwired"
    | "unauthenticated"
    | "ok"
    | "throttled"
    | "error";
  missing: string[];
  /** The last snapshot that was read successfully, kept through throttling and errors. */
  snapshot: CloudflareSnapshot | null;
  observedAt: number | null;
  message: string | null;
  isLoading: boolean;
};

export type CheckRollup = {
  headSha: string;
  state: "passing" | "failing" | "pending" | "none";
  failing: string[];
};

export type PullRequestRow = {
  number: number;
  title: string;
  url: string;
  headRef: string;
  headSha: string;
  isDraft: boolean;
  checks: CheckRollup | null;
  /** Unresolved review threads counted so far. */
  unresolvedThreads: number;
  /** False while the pagination is unfinished: the count shows "Counting". */
  isThreadCountComplete: boolean;
  /** Why the last read of the checks or threads failed, when it did; the old snapshot is kept. */
  readError: string | null;
  /** An NL issue named in the title or branch. */
  issueIdentifier: string | null;
  /** Linear's status for that issue once Linear confirmed it; null while unverified. */
  issueStatus: string | null;
};

export type PullRequestView = {
  repository: string | null;
  rows: PullRequestRow[];
  /** Kept apart from the checks and threads: a 304 only says the list is unchanged. */
  listEtag: string | null;
  observedAt: number | null;
  message: string | null;
  isBackedOff: boolean;
  isLoading: boolean;
};

export type ExplanationSubject = "local" | "linear" | "cloudflare";

/** What the person last asked to have explained, and which observation it was built from. */
export type ExplanationRecord = {
  subject: ExplanationSubject;
  /** The observation key the prompt was built from. */
  observationKey: string;
  askedAt: number;
  promptCharacters: number;
  error: string | null;
};

export type ActionLine = { text: string; isError: boolean };

declare module "claude-code" {
  interface PluginState {
    "narrowleaf-worktree": {
      checkout: Shaped<CheckoutInfo | null>;
      tab: Shaped<TabName>;
      local: Shaped<LocalObservation | null>;
      localBusy: Shaped<LocalActionName | "refresh" | null>;
      localResult: Shaped<LocalActionResult | null>;
      linear: Shaped<LinearView>;
      cloudflare: Shaped<CloudflareView>;
      pullRequests: Shaped<PullRequestView>;
      explanations: Shaped<ExplanationRecord[]>;
    };
  }
}
