// Turns what Pueue, Portless and the sign-in page say into one answer about a checkout
// (documentation/worktree-delivery-contract.md, "Local evidence and actions").
import { hostnameFor, type CheckoutIdentity } from "./checkout.ts";
import {
  listRoutes,
  runCommand,
  type RouteList,
  type Runner,
  workingDirectoryOf,
  certificateAuthorityPath,
} from "./portless.ts";
import {
  queryTasks,
  tasksOfCheckout,
  type PueueTask,
  type CheckoutTasks,
} from "./pueue.ts";
import type { Terminate } from "./processes.ts";
import {
  findOwnedRoute,
  probeSignIn,
  readAuthority,
  type Fetcher,
  type Ownership,
  type ProbeResult,
} from "./readiness.ts";

export type CheckoutState =
  | "stopped"
  | "queued"
  | "paused"
  | "starting"
  | "ready"
  | "failed"
  | "unavailable"
  | "external";

export type CheckoutStatus = {
  checkoutPath: string;
  state: CheckoutState;
  observedAt: string;
  taskId?: number;
  /** True for a failed status whose task has finished, so start may clear it and go again. */
  taskEnded?: true;
  httpsUrl?: string;
  loopbackUrl?: string;
  reason?: string;
};

/** The existing two-minute dev-server startup budget. */
export const startupWindowInMilliseconds = 120_000;

export type Observations = {
  identity: CheckoutIdentity;
  now: number;
  /** Null when Pueue couldn't be asked. */
  tasks: PueueTask[] | null;
  routes: RouteList;
  ownership: Ownership;
  /** Null when no probe was attempted. */
  probe: ProbeResult | null;
};

type Base = Pick<CheckoutStatus, "checkoutPath" | "observedAt">;

function loopbackUrl(identity: CheckoutIdentity): string {
  return `http://localhost:${String(identity.ports.dev)}`;
}

function unavailable(base: Base, reason: string): CheckoutStatus {
  return { ...base, state: "unavailable", reason };
}

function branchNote(
  identity: CheckoutIdentity,
  hostname: string,
): string | undefined {
  const expected = hostnameFor(identity.slug);
  return hostname === expected
    ? undefined
    : `Started as ${hostname}; this branch now implies ${expected}. Stop and start to move it.`;
}

function withRoute(
  status: CheckoutStatus,
  observations: Observations,
): CheckoutStatus {
  const { ownership, identity } = observations;
  if (ownership.state !== "owned") return status;
  const note = branchNote(identity, ownership.route.hostname);
  return {
    ...status,
    httpsUrl: ownership.route.url,
    loopbackUrl: loopbackUrl(identity),
    ...(note === undefined || status.reason !== undefined
      ? {}
      : { reason: note }),
  };
}

function runningStatus(
  base: Base,
  task: PueueTask,
  observations: Observations,
): CheckoutStatus {
  const { ownership, probe, now } = observations;
  const start = { ...base, taskId: task.id };
  if (ownership.state === "owned" && probe?.ok === true) {
    return { ...start, state: "ready" };
  }
  const elapsed = now - (task.startedAt ?? now);
  if (elapsed <= startupWindowInMilliseconds) {
    return { ...start, state: "starting" };
  }
  const why =
    probe !== null && !probe.ok
      ? probe.reason
      : "No route appeared inside the startup window.";
  return { ...start, state: "failed", reason: why };
}

function liveStatus(
  base: Base,
  task: PueueTask,
  observations: Observations,
): CheckoutStatus {
  if (task.kind === "queued") {
    return { ...base, state: "queued", taskId: task.id };
  }
  if (task.kind === "paused" || task.kind === "stashed") {
    return {
      ...base,
      state: "paused",
      taskId: task.id,
      reason:
        task.kind === "stashed" ? "Stashed in Pueue." : "Paused in Pueue.",
    };
  }
  return runningStatus(base, task, observations);
}

function idleStatus(
  base: Base,
  mine: CheckoutTasks,
  observations: Observations,
): CheckoutStatus {
  const { finished } = mine;
  if (finished !== null) {
    return {
      ...base,
      state: "failed",
      taskId: finished.id,
      taskEnded: true,
      reason: `The task ended: ${finished.outcome ?? "unknown"}.`,
    };
  }
  if (observations.ownership.state === "owned") {
    const { probe } = observations;
    return probe !== null && !probe.ok
      ? { ...base, state: "external", reason: probe.reason }
      : { ...base, state: "external" };
  }
  return { ...base, state: "stopped" };
}

/** The checkout's state from one set of observations. Pure, so each case can be tested. */
export function deriveStatus(observations: Observations): CheckoutStatus {
  const { identity, tasks, routes, ownership, now } = observations;
  const base = {
    checkoutPath: identity.path,
    observedAt: new Date(now).toISOString(),
  };
  if (tasks === null) return unavailable(base, "Pueue isn't answering.");
  if (!routes.ok) return unavailable(base, routes.reason);
  if (ownership.state === "unverifiable" || ownership.state === "conflict") {
    return unavailable(base, ownership.reason);
  }
  const mine = tasksOfCheckout(tasks, identity);
  if (mine.elsewhere.length > 0) {
    return unavailable(base, "Another folder runs a task with this label.");
  }
  if (mine.live.length > 1) {
    return unavailable(
      base,
      "More than one live task belongs to this checkout.",
    );
  }
  const [live] = mine.live;
  const status =
    live === undefined
      ? idleStatus(base, mine, observations)
      : liveStatus(base, live, observations);
  return withRoute(status, observations);
}

export type Dependencies = {
  run: Runner;
  fetcher?: Fetcher;
  now: () => number;
  /** Ends a leftover process. Tests replace it so nothing real is signalled. */
  terminate?: Terminate;
  /** Waits between steps. Tests replace it so they don't sleep. */
  wait?: (milliseconds: number) => Promise<void>;
  /** Where the start lock lives. Tests give each run its own folder. */
  lockDirectory?: string;
  /** The environment a new task would inherit. Tests give a made-up one, never the real one. */
  environment?: Record<string, string | undefined>;
};

export const defaultDependencies: Dependencies = {
  run: runCommand,
  now: () => Date.now(),
};

/** Asks Pueue and Portless, probes a route that is the checkout's own, and derives the state. */
export async function observeCheckout(
  identity: CheckoutIdentity,
  dependencies: Dependencies = defaultDependencies,
): Promise<CheckoutStatus> {
  const { run, fetcher, now } = dependencies;
  const tasks = queryTasks(run);
  const routes = listRoutes(run);
  const ownership: Ownership = routes.ok
    ? findOwnedRoute({
        identity,
        routes: routes.routes,
        workingDirectoryOf: (pid) => workingDirectoryOf(pid, run),
      })
    : { state: "none" };
  const probe =
    ownership.state === "owned"
      ? await probeSignIn(
          ownership.route.url,
          readAuthority(certificateAuthorityPath(run)),
          fetcher,
        )
      : null;
  return deriveStatus({
    identity,
    now: now(),
    tasks,
    routes,
    ownership,
    probe,
  });
}
