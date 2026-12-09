// The operations behind `node scripts/worktree-dev.ts`: launch, probe, start, status, logs and stop
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { portlessNameFor, type CheckoutIdentity } from "./checkout.ts";
import {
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
import { portIsFree, sweepStrays, terminateProcess } from "./processes.ts";
import { findOwnedRoute } from "./readiness.ts";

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
  const status = await observeCheckout(identity, dependencies);
  const passed = status.state === "ready" || status.state === "external";
  return passed
    ? {
        exitCode: 0,
        message: `${ownership.route.url} answers the sign-in page.`,
      }
    : { exitCode: 1, message: describeStatus(status) };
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

/** Starts the dev task, or returns the one this checkout already has. */
export async function startOperation(
  identity: CheckoutIdentity,
  options: StartOptions,
): Promise<Outcome> {
  const dependencies = options.dependencies ?? defaultDependencies;
  const status = await observeCheckout(identity, dependencies);
  const existing = existingTaskOutcome(status);
  if (existing !== null) return existing;
  if (status.state === "failed" && status.taskId !== undefined) {
    removeTask(status.taskId, dependencies.run);
  }
  const id = addTask(identity, dependencies.run);
  if (id === null) {
    return { exitCode: 1, message: "Pueue wouldn't add the task." };
  }
  if (!options.wait) {
    return { exitCode: 0, message: `Started task ${String(id)}.` };
  }
  const settled = await waitForSettled(identity, dependencies);
  const good = settled.state === "ready";
  return {
    exitCode: good ? 0 : 1,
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
): Promise<void> {
  const pause = dependencies.wait ?? sleep;
  const deadline = dependencies.now() + taskFinishInMilliseconds;
  while (dependencies.now() < deadline) {
    const task = queryTasks(dependencies.run)?.find((entry) => entry.id === id);
    if (task === undefined || task.kind === "done") return;
    await pause(250);
  }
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
  return portIsFree(identity, dependencies.run)
    ? null
    : `something in this checkout still listens on port ${String(identity.ports.dev)}`;
}

/** Stops only this checkout's verified task and what it left behind. Safe to repeat. */
export async function stopOperation(
  identity: CheckoutIdentity,
  dependencies: Dependencies = defaultDependencies,
): Promise<Outcome> {
  const status = await observeCheckout(identity, dependencies);
  // With Pueue not running there is no task to stop, but a leftover server can still be swept.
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
  if (taskId !== undefined) {
    killTask(taskId, dependencies.run);
    await waitUntilFinished(taskId, dependencies);
    removeTask(taskId, dependencies.run);
  }
  const problem = await clearLeftovers(identity, dependencies);
  const subject =
    taskId === undefined ? "Nothing to stop" : `Stopped task ${String(taskId)}`;
  return problem === null
    ? { exitCode: 0, message: `${subject}.` }
    : { exitCode: 1, message: `${subject}, but ${problem}.` };
}
