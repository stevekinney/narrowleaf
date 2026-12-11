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

/** Only a task with this checkout's exact label and working directory counts as its own. */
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

/** Adds the dev task and starts it at once, so two long-lived tasks need no queue limit changed. */
export function addTask(
  identity: CheckoutIdentity,
  run: Runner = runCommand,
): number | null {
  const result = run("pueue", [
    "add",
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
