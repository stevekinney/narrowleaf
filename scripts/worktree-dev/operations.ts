// The operations behind `node scripts/worktree-dev.ts`: launch, probe, start, status, logs and stop
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { portlessNameFor, type CheckoutIdentity } from "./checkout.ts";
import {
  certificateAuthorityPath,
  listRoutes,
  portlessBinary,
  runCommand,
  workingDirectoryOf,
  type Runner,
} from "./portless.ts";
import {
  addTask,
  killTask,
  queryTasks,
  readLogs,
  removeTask,
  tasksOfCheckout,
} from "./pueue.ts";
import {
  defaultDependencies,
  observeCheckout,
  startupWindowInMilliseconds,
  type CheckoutStatus,
  type Dependencies,
} from "./status.ts";
import { withCheckoutLock } from "./lock.ts";
import { listenersOnPort, sweepStrays, terminateProcess } from "./processes.ts";
import { findOwnedRoute, probeSignIn, readAuthority } from "./readiness.ts";

export type Outcome = { exitCode: 0 | 1; message: string };

const pollIntervalInMilliseconds = 2000;
const routeClearanceInMilliseconds = 10_000;
const taskFinishInMilliseconds = 5000;

/** What Portless runs for the foreground launch: the checkout's name, its fixed port and the dev server. */
export function launchInvocation(identity: CheckoutIdentity): {
  command: string;
  arguments: string[];
} {
  const port = String(identity.ports.dev);
  return {
    command: portlessBinary(),
    arguments: [
      portlessNameFor(identity.slug),
      "--app-port",
      port,
      "pnpm",
      "--filter",
      "@narrowleaf/web",
      "run",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--strictPort",
    ],
  };
}

const sleep = (milliseconds: number) =>
  new Promise<void>((done) => setTimeout(done, milliseconds));

/** One line a person can read, for the states that aren't ready. */
export function describeStatus(status: CheckoutStatus): string {
  const detail = status.reason === undefined ? "" : ` ${status.reason}`;
  const where = status.httpsUrl === undefined ? "" : ` ${status.httpsUrl}`;
  return `${status.state}.${where}${detail}`.trim();
}

type LaunchOptions = { insideTask: boolean; dependencies?: Dependencies };

/**
 * Refuses to launch over a route or task that already belongs to this checkout. Inside the
 * checkout's own Pueue task, that task is the launch itself, so only an existing route blocks it.
 */
export async function launchBlocker(
  identity: CheckoutIdentity,
  options: LaunchOptions,
): Promise<string | null> {
  const status = await observeCheckout(
    identity,
    options.dependencies ?? defaultDependencies,
  );
  const idle = status.state === "stopped" || status.state === "failed";
  const ownTaskOnly =
    options.insideTask &&
    status.state === "starting" &&
    status.httpsUrl === undefined;
  return idle || ownTaskOnly
    ? null
    : `Not launching: ${describeStatus(status)}`;
}

export async function probeOperation(
  identity: CheckoutIdentity,
  dependencies: Dependencies = defaultDependencies,
): Promise<Outcome> {
  const routes = listRoutes(dependencies.run);
  if (!routes.ok) return { exitCode: 1, message: routes.reason };
  const ownership = findOwnedRoute({
    identity,
    routes: routes.routes,
    workingDirectoryOf: (pid) => workingDirectoryOf(pid, dependencies.run),
  });
  if (ownership.state === "none") {
    return { exitCode: 1, message: "No route points at this checkout's port." };
  }
  if (ownership.state !== "owned") {
    return { exitCode: 1, message: ownership.reason };
  }
  // The route's owner is verified; whether the page answers is its own question.
  const result = await probeSignIn(
    ownership.route.url,
    readAuthority(certificateAuthorityPath(dependencies.run)),
    dependencies.fetcher,
  );
  return result.ok
    ? {
        exitCode: 0,
        message: `${ownership.route.url} answers the sign-in page.`,
      }
    : { exitCode: 1, message: result.reason };
}

export async function waitForSettled(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<CheckoutStatus> {
  const deadline = dependencies.now() + startupWindowInMilliseconds;
  let status = await observeCheckout(identity, dependencies);
  while (status.state === "starting" && dependencies.now() < deadline) {
    await sleep(pollIntervalInMilliseconds);
    status = await observeCheckout(identity, dependencies);
  }
  return status;
}

type StartOptions = { wait: boolean; dependencies?: Dependencies };

/** A start that has nothing to do: the task already exists, or something stops a new one. */
function existingTaskOutcome(status: CheckoutStatus): Outcome | null {
  if (status.taskId !== undefined && status.state !== "failed") {
    return {
      exitCode: 0,
      message: `Task ${String(status.taskId)} is ${describeStatus(status)}`,
    };
  }
  if (status.state === "unavailable" || status.state === "external") {
    return { exitCode: 1, message: `Not starting: ${describeStatus(status)}` };
  }
  return null;
}

/**
 * A failed status can mean a finished task or a live one that never became ready. Only a finished
 * task is cleared here; a live one has to be stopped first, because Pueue won't remove it.
 */
function replaceFinishedTask(
  status: CheckoutStatus,
  dependencies: Dependencies,
): Outcome | null {
  if (status.state !== "failed" || status.taskId === undefined) return null;
  const task = queryTasks(dependencies.run)?.find(
    (entry) => entry.id === status.taskId,
  );
  if (task !== undefined && task.kind !== "done") {
    return {
      exitCode: 1,
      message: `Task ${String(task.id)} is still running but isn't ready (${status.reason ?? "no reason given"}). Run stop, then start.`,
    };
  }
  return removeTask(status.taskId, dependencies.run)
    ? null
    : {
        exitCode: 1,
        message: `Pueue wouldn't clear task ${String(status.taskId)}.`,
      };
}

/** Starts the dev task, or returns the one this checkout already has. */
export async function startOperation(
  identity: CheckoutIdentity,
  options: StartOptions,
): Promise<Outcome> {
  const dependencies = options.dependencies ?? defaultDependencies;
  // Looking for a task and adding one happen under a lock shared by every CLI process, so two
  // starts can't both see none. Waiting for readiness happens after it is released.
  const locked = await withCheckoutLock(
    identity,
    async () => await findOrAddTask(identity, dependencies),
    lockOptions(dependencies),
  );
  if (!locked.acquired) return { exitCode: 1, message: busyMessage };
  const { value } = locked;
  if ("outcome" in value) return value.outcome;
  if (options.wait) {
    return await settledOutcome(value.taskId, identity, dependencies);
  }
  return (
    value.existing ?? {
      exitCode: 0,
      message: `Started task ${String(value.taskId)}.`,
    }
  );
}

/** Either the answer already, or the task to report: `existing` is set when it was reused. */
type TaskFound =
  { outcome: Outcome } | { taskId: number; existing: Outcome | null };

async function findOrAddTask(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<TaskFound> {
  const status = await observeCheckout(identity, dependencies);
  const existing = existingTaskOutcome(status);
  if (existing !== null) {
    // Reusing a task still has to honor --wait, so it works as a readiness gate.
    return status.taskId === undefined
      ? { outcome: existing }
      : { taskId: status.taskId, existing };
  }
  const replaced = replaceFinishedTask(status, dependencies);
  if (replaced !== null) return { outcome: replaced };
  const id = addTask(identity, dependencies.run, dependencies.environment);
  if (id === null) {
    return {
      outcome: { exitCode: 1, message: "Pueue wouldn't add the task." },
    };
  }
  return { taskId: id, existing: null };
}

async function settledOutcome(
  id: number,
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<Outcome> {
  const settled = await waitForSettled(identity, dependencies);
  return {
    exitCode: settled.state === "ready" ? 0 : 1,
    message: `Task ${String(id)} is ${describeStatus(settled)}`,
  };
}

export type LogsPlan =
  { kind: "none"; message: string } | { kind: "task"; id: number };

/** Logs belong to the verified task only. */
export function planLogs(
  identity: CheckoutIdentity,
  run: Runner = runCommand,
): LogsPlan {
  const tasks = queryTasks(run);
  if (tasks === null)
    return { kind: "none", message: "Pueue isn't answering." };
  const mine = tasksOfCheckout(tasks, identity);
  const [live] = mine.live;
  const task = live ?? mine.finished;
  if (mine.live.length > 1 || mine.elsewhere.length > 0) {
    return { kind: "none", message: "Task ownership is ambiguous." };
  }
  return task === null
    ? { kind: "none", message: "This checkout has no task." }
    : { kind: "task", id: task.id };
}

export function logsOperation(
  identity: CheckoutIdentity,
  lines: number,
  run: Runner = runCommand,
): Outcome {
  const plan = planLogs(identity, run);
  if (plan.kind === "none") return { exitCode: 1, message: plan.message };
  const text = readLogs(plan.id, lines, run);
  return text === null
    ? { exitCode: 1, message: `Couldn't read task ${String(plan.id)}'s log.` }
    : { exitCode: 0, message: text };
}

async function routeIsGone(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<boolean> {
  const pause = dependencies.wait ?? sleep;
  const deadline = dependencies.now() + routeClearanceInMilliseconds;
  for (;;) {
    const routes = listRoutes(dependencies.run);
    if (
      routes.ok &&
      !routes.routes.some((route) => route.port === identity.ports.dev)
    ) {
      return true;
    }
    if (dependencies.now() >= deadline) return false;
    await pause(500);
  }
}

/** Pueue can't remove a task until it has finished, so wait for it to. */
async function waitUntilFinished(
  id: number,
  dependencies: Dependencies,
): Promise<boolean> {
  const pause = dependencies.wait ?? sleep;
  const deadline = dependencies.now() + taskFinishInMilliseconds;
  for (;;) {
    const task = queryTasks(dependencies.run)?.find((entry) => entry.id === id);
    if (task === undefined || task.kind === "done") return true;
    if (dependencies.now() >= deadline) break;
    await pause(250);
  }
  return false;
}

/** Kills a live task, waits until it has finished and clears it. Returns what went wrong, if anything. */
async function endTask(
  id: number,
  dependencies: Dependencies,
): Promise<string | null> {
  const { run } = dependencies;
  const name = `task ${String(id)}`;
  const kind = queryTasks(run)?.find((entry) => entry.id === id)?.kind;
  if (kind === "running" || kind === "paused") {
    if (!killTask(id, run)) return `Pueue wouldn't kill ${name}`;
    if (!(await waitUntilFinished(id, dependencies))) {
      return `${name} was still running after ${String(taskFinishInMilliseconds / 1000)} seconds`;
    }
  }
  removeTask(id, run);
  const remains = queryTasks(run)?.some((entry) => entry.id === id) ?? true;
  return remains ? `Pueue wouldn't remove ${name}` : null;
}

/** Ends what the task left behind, then reports whether the route and the port are both clear. */
async function clearLeftovers(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<string | null> {
  await sweepStrays(identity, {
    run: dependencies.run,
    terminate: dependencies.terminate ?? terminateProcess,
    wait: dependencies.wait ?? sleep,
  });
  if (!(await routeIsGone(identity, dependencies))) {
    return "its route is still registered";
  }
  const holders = listenersOnPort(identity.ports.dev, dependencies.run);
  if (holders === null) {
    return `it couldn't check whether port ${String(identity.ports.dev)} is free, because lsof didn't answer`;
  }
  return holders.length === 0
    ? null
    : `something in this checkout still listens on port ${String(identity.ports.dev)}`;
}

/** Stops only this checkout's verified task and what it left behind. Safe to repeat. */
export async function stopOperation(
  identity: CheckoutIdentity,
  dependencies: Dependencies = defaultDependencies,
): Promise<Outcome> {
  // The whole stop holds the lock `start` takes, so a start can't add a task between the old
  // task ending and the leftovers being cleared.
  const locked = await withCheckoutLock(
    identity,
    async () => await stopWhileLocked(identity, dependencies),
    lockOptions(dependencies),
  );
  return locked.acquired ? locked.value : { exitCode: 1, message: busyMessage };
}

const busyMessage =
  "Another start or stop of this checkout is still running; try again.";

function lockOptions(dependencies: Dependencies) {
  return dependencies.lockDirectory === undefined
    ? {}
    : { directory: dependencies.lockDirectory };
}

async function stopWhileLocked(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Promise<Outcome> {
  const status = await observeCheckout(identity, dependencies);
  // With Pueue not running there is no task, so only the route and the port are checked.
  const pueueDown = queryTasks(dependencies.run) === null;
  if (status.state === "unavailable" && !pueueDown) {
    return { exitCode: 1, message: `Not stopping: ${describeStatus(status)}` };
  }
  if (status.state === "external") {
    return {
      exitCode: 1,
      message: `A server outside Pueue serves this checkout; stop that process yourself. ${describeStatus(status)}`,
    };
  }
  const { taskId } = status;
  if (taskId === undefined) return nothingToStop(identity, dependencies);
  const subject = `Stopped task ${String(taskId)}`;
  const taskProblem = await endTask(taskId, dependencies);
  if (taskProblem !== null) {
    return { exitCode: 1, message: `Not stopped: ${taskProblem}.` };
  }
  const problem = await clearLeftovers(identity, dependencies);
  return problem === null
    ? { exitCode: 0, message: `${subject}.` }
    : { exitCode: 1, message: `${subject}, but ${problem}.` };
}

/**
 * With no verified task there is nothing to signal. It succeeds when the route and the port are
 * free, so a removal isn't blocked, and otherwise names what holds them without touching it.
 */
function nothingToStop(
  identity: CheckoutIdentity,
  dependencies: Dependencies,
): Outcome {
  const routes = listRoutes(dependencies.run);
  const routeHeld =
    !routes.ok ||
    routes.routes.some((route) => route.port === identity.ports.dev);
  const holders = listenersOnPort(identity.ports.dev, dependencies.run);
  if (holders === null) {
    return {
      exitCode: 1,
      message: `Not stopping: lsof didn't answer, so port ${String(identity.ports.dev)} can't be checked.`,
    };
  }
  if (!routeHeld && holders.length === 0) {
    return { exitCode: 0, message: "Nothing to stop." };
  }
  const who =
    holders.length === 0 ? "a route" : `process ${holders.join(", ")}`;
  return {
    exitCode: 1,
    message: `No Pueue task of this checkout's is running, but ${who} holds port ${String(identity.ports.dev)}. Stop it yourself.`,
  };
}
