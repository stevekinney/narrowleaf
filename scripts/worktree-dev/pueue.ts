// Reads and drives Pueue for one checkout's dev task
// (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import type { CheckoutIdentity } from "./checkout.ts";
import { runCommand, type Runner } from "./portless.ts";

export type TaskKind = "queued" | "running" | "paused" | "stashed" | "done";

export type PueueTask = {
  id: number;
  label: string | null;
  path: string;
  kind: TaskKind;
  /** When the task started running, in milliseconds since the epoch. */
  startedAt: number | null;
  /** How a finished task ended: "success", "killed" or "failed (exit 3)". */
  outcome: string | null;
};

type Unknown = Record<string, unknown>;

function isRecord(value: unknown): value is Unknown {
  return typeof value === "object" && value !== null;
}

function timestamp(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function describeResult(result: unknown): string | null {
  if (result === "Success") return "success";
  if (result === "Killed") return "killed";
  if (isRecord(result) && typeof result.Failed === "number") {
    return `failed (exit ${String(result.Failed)})`;
  }
  return typeof result === "string" ? result.toLowerCase() : "unknown";
}

const kinds: Record<string, TaskKind> = {
  Queued: "queued",
  Running: "running",
  Paused: "paused",
  Stashed: "stashed",
  Done: "done",
};

/** The one key of a status such as `{"Running": {...}}`, and what is under it. */
function statusOf(status: Unknown): { kind: TaskKind; fields: Unknown } | null {
  const [name] = Object.keys(status);
  const kind = name === undefined ? undefined : kinds[name];
  if (name === undefined || kind === undefined) return null;
  const detail = status[name];
  return { kind, fields: isRecord(detail) ? detail : {} };
}

function toTask(value: unknown): PueueTask | null {
  if (!isRecord(value) || !isRecord(value.status)) return null;
  const { id, label, path } = value;
  const status = statusOf(value.status);
  if (typeof id !== "number" || typeof path !== "string") return null;
  if (status === null) return null;
  const { kind, fields } = status;
  return {
    id,
    label: typeof label === "string" ? label : null,
    path,
    kind,
    startedAt: timestamp(fields.start),
    outcome: kind === "done" ? describeResult(fields.result) : null,
  };
}

/** The tasks in `pueue status --json`, or null when the text isn't that. */
export function parseTasks(text: string): PueueTask[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.tasks)) return null;
  const tasks = Object.values(parsed.tasks).map(toTask);
  return tasks.every((task) => task !== null) ? tasks : null;
}

export function queryTasks(run: Runner = runCommand): PueueTask[] | null {
  const result = run("pueue", ["status", "--json"]);
  return result.status === 0 ? parseTasks(result.stdout) : null;
}

export type CheckoutTasks = {
  /** Tasks carrying this checkout's label and working directory that haven't finished. */
  live: PueueTask[];
  /** The most recent finished one, if any. */
  finished: PueueTask | null;
  /** Tasks with this checkout's label that run somewhere else. */
  elsewhere: PueueTask[];
};

/**
 * Only a task with this checkout's exact label and working directory counts as its own. The group
 * doesn't matter, so a task started before the dev group existed is still found and stopped.
 */
export function tasksOfCheckout(
  tasks: PueueTask[],
  identity: CheckoutIdentity,
): CheckoutTasks {
  const labelled = tasks.filter((task) => task.label === identity.taskLabel);
  const mine = labelled.filter((task) => task.path === identity.path);
  const finished = mine
    .filter((task) => task.kind === "done")
    .sort((first, second) => second.id - first.id);
  return {
    live: mine.filter((task) => task.kind !== "done"),
    finished: finished[0] ?? null,
    elsewhere: labelled.filter((task) => task.path !== identity.path),
  };
}

/** `--task` tells launch it runs inside the checkout's own Pueue task, so that task isn't a reason to refuse. */
export const launchCommand = [
  "node",
  "scripts/worktree-dev.ts",
  "launch",
  "--task",
];

/**
 * The Pueue group every checkout's dev task runs in. It allows any number of tasks at once, so a
 * long-lived dev server never holds the single slot of Pueue's `default` group.
 */
export const taskGroup = "narrowleaf-dev";

/** The parallel-task limit of each Pueue group, or null when `pueue group --json` can't be read. */
export function parseGroups(text: string): Map<string, number> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const groups = new Map<string, number>();
  for (const [name, group] of Object.entries(parsed)) {
    if (isRecord(group) && typeof group.parallel_tasks === "number") {
      groups.set(name, group.parallel_tasks);
    }
  }
  return groups;
}

function readGroups(run: Runner): Map<string, number> | null {
  const result = run("pueue", ["group", "--json"]);
  return result.status === 0 ? parseGroups(result.stdout) : null;
}

/** Makes sure the dev group exists with no limit. Another checkout may create it at the same moment. */
export function ensureGroup(run: Runner = runCommand): boolean {
  const before = readGroups(run);
  if (before === null) return false;
  const limit = before.get(taskGroup);
  if (limit === 0) return true;
  if (limit !== undefined) {
    return run("pueue", ["parallel", "--group", taskGroup, "0"]).status === 0;
  }
  if (
    run("pueue", ["group", "add", "--parallel", "0", taskGroup]).status === 0
  ) {
    return true;
  }
  return readGroups(run)?.has(taskGroup) ?? false;
}

type Environment = Record<string, string | undefined>;

/** Names that look like they hold a credential. Pueue stores and prints the environment of every task. */
const credentialName = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i;

/** The variables to leave out of the task. The dev server reads its secrets from `.dev.vars`. */
export function credentialNames(environment: Environment): string[] {
  return Object.keys(environment)
    .filter((name) => credentialName.test(name))
    .sort();
}

/** Adds the dev task to its own group and starts it at once, without the caller's credentials. */
export function addTask(
  identity: CheckoutIdentity,
  run: Runner = runCommand,
  environment: Environment = process.env,
): number | null {
  if (!ensureGroup(run)) return null;
  const unset = credentialNames(environment).flatMap((name) => ["-u", name]);
  const result = run("env", [
    ...unset,
    "pueue",
    "add",
    "--group",
    taskGroup,
    "--immediate",
    "--print-task-id",
    "--label",
    identity.taskLabel,
    "--working-directory",
    identity.path,
    "--",
    ...launchCommand,
  ]);
  const id = Number.parseInt(result.stdout.trim(), 10);
  return result.status === 0 && Number.isInteger(id) ? id : null;
}

export function killTask(id: number, run: Runner = runCommand): boolean {
  return run("pueue", ["kill", String(id)]).status === 0;
}

export function removeTask(id: number, run: Runner = runCommand): boolean {
  return run("pueue", ["remove", String(id)]).status === 0;
}

/** The last lines of a task's output. */
export function readLogs(
  id: number,
  lines: number,
  run: Runner = runCommand,
): string | null {
  const result = run("pueue", ["log", "--lines", String(lines), String(id)]);
  return result.status === 0 ? result.stdout : null;
}
