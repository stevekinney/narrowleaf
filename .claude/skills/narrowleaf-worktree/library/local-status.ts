// Pure rules for the Local tab: what the CLI's answer means, what to show and which actions it allows.
// Nothing here runs a process. The state and the reason shown are the CLI's, never the mod's guess.
import type {
  LocalActionName,
  LocalObservation,
  LocalState,
  LocalStatus,
} from "../types";

export const localStates: readonly LocalState[] = [
  "stopped",
  "queued",
  "paused",
  "starting",
  "ready",
  "failed",
  "unavailable",
  "external",
];

const maximumOutputCharacters = 4000;

export function isLocalState(value: unknown): value is LocalState {
  return localStates.some((state) => state === value);
}

/** Only web addresses are ever drawn as links or opened. */
export function isWebAddress(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/** The mod's own "unavailable": the CLI could not be asked, or said something unreadable. */
export function unavailableObservation(
  checkoutPath: string,
  reason: string,
  now: number,
): LocalObservation {
  return {
    isFromCli: false,
    receivedAt: now,
    status: {
      checkoutPath,
      state: "unavailable",
      observedAt: new Date(now).toISOString(),
      reason,
    },
  };
}

type OptionalFields = Pick<
  LocalStatus,
  "httpsUrl" | "loopbackUrl" | "reason" | "taskId" | "taskEnded"
>;

const wrongType = "one of its optional fields has the wrong type";
const addressKeys = ["httpsUrl", "loopbackUrl"] as const;

function readOptionalFields(
  record: Record<string, unknown>,
): OptionalFields | string {
  const fields: OptionalFields = {};
  for (const key of addressKeys) {
    const value = record[key];
    if (value !== undefined) {
      if (typeof value !== "string") return wrongType;
      if (!isWebAddress(value)) return `${key} is not a web address`;
      fields[key] = value;
    }
  }
  const { reason, taskId, taskEnded } = record;
  if (taskEnded !== undefined) {
    if (taskEnded !== true) return wrongType;
    fields.taskEnded = true;
  }
  if (reason !== undefined) {
    if (typeof reason !== "string") return wrongType;
    fields.reason = reason;
  }
  if (taskId !== undefined) {
    if (typeof taskId !== "number") return wrongType;
    fields.taskId = taskId;
  }
  return fields;
}

function readStatus(record: Record<string, unknown>): LocalStatus | string {
  const { checkoutPath, state, observedAt } = record;
  if (typeof checkoutPath !== "string" || typeof observedAt !== "string") {
    return "it lacks checkoutPath or observedAt";
  }
  if (!isLocalState(state)) {
    return `it names an unknown state (${JSON.stringify(state)})`;
  }
  const optional = readOptionalFields(record);
  if (typeof optional === "string") return optional;
  return { checkoutPath, state, observedAt, ...optional };
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    const isObject =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
    return isObject ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Turns the CLI's stdout into an observation. The CLI exits 1 for "unavailable" and still prints
 * JSON, so the exit code is never consulted: the text decides. Anything unreadable is "unavailable"
 * with the reason, so the pane never shows a state the CLI did not report.
 */
export function parseStatusOutput(
  stdout: string,
  checkoutPath: string,
  now: number,
): LocalObservation {
  const text = stdout.trim();
  if (text === "") {
    return unavailableObservation(
      checkoutPath,
      "The status command printed nothing.",
      now,
    );
  }
  const record = parseJsonObject(text) ?? parseJsonObject(lastLine(text));
  if (record === null) {
    return unavailableObservation(
      checkoutPath,
      "The status command did not print one JSON object.",
      now,
    );
  }
  const status = readStatus(record);
  if (typeof status === "string") {
    return unavailableObservation(
      checkoutPath,
      `The status command's answer is unusable: ${status}.`,
      now,
    );
  }
  return { status, isFromCli: true, receivedAt: now };
}

function lastLine(text: string): string {
  const lines = text.split("\n");
  return lines[lines.length - 1] ?? "";
}

export type Availability = { isEnabled: boolean; reason: string };

export type LocalActions = {
  start: Availability;
  stop: Availability;
  logs: Availability;
  /** The address Open app points at, or null. */
  openApplication: { url: string | null; reason: string };
};

const hasTaskStates: readonly LocalState[] = [
  "queued",
  "paused",
  "starting",
  "ready",
  "failed",
];

function startAvailability(status: LocalStatus): Availability {
  if (status.state === "stopped") return { isEnabled: true, reason: "" };
  // A failed task that is still running makes the CLI refuse; only an ended one can be replaced.
  if (status.state === "failed") {
    return status.taskEnded === true
      ? { isEnabled: true, reason: "" }
      : {
          isEnabled: false,
          reason: "The task is still running but isn't ready. Stop it first.",
        };
  }
  const reasons: Record<LocalState, string> = {
    stopped: "",
    failed: "",
    queued: "A task is already queued.",
    paused: "A task is already paused. Stop it first.",
    starting: "A task is already starting.",
    ready: "The server is already running.",
    external: "A server outside Pueue serves this checkout.",
    unavailable: "Task actions are off while ownership is unavailable.",
  };
  return { isEnabled: false, reason: reasons[status.state] };
}

function stopAvailability(status: LocalStatus): Availability {
  const hasTask = status.taskId !== undefined;
  if (hasTask && hasTaskStates.includes(status.state)) {
    return { isEnabled: true, reason: "" };
  }
  if (status.state === "external") {
    return {
      isEnabled: false,
      reason: "A server outside Pueue serves this checkout; stop it yourself.",
    };
  }
  if (status.state === "unavailable") {
    return {
      isEnabled: false,
      reason: "Task actions are off while ownership is unavailable.",
    };
  }
  return { isEnabled: false, reason: "There is no task to stop." };
}

function logsAvailability(status: LocalStatus): Availability {
  const hasTask = status.taskId !== undefined;
  if (hasTask && hasTaskStates.includes(status.state)) {
    return { isEnabled: true, reason: "" };
  }
  if (status.state === "unavailable") {
    return {
      isEnabled: false,
      reason: "Task actions are off while ownership is unavailable.",
    };
  }
  return { isEnabled: false, reason: "This checkout has no task." };
}

function openApplicationAddress(
  status: LocalStatus,
): LocalActions["openApplication"] {
  const isOpenable = status.state === "ready" || status.state === "external";
  if (isOpenable && status.httpsUrl !== undefined) {
    return { url: status.httpsUrl, reason: "" };
  }
  return {
    url: null,
    reason: isOpenable
      ? "The CLI reported no HTTPS address."
      : "Open app needs a verified route.",
  };
}

/**
 * Which actions the CLI would accept, from the state alone, so the pane never offers one the CLI
 * would refuse. Start and Stop are separate. One action at a time: `busy` disables the others.
 */
export function availableActions(
  status: LocalStatus,
  busy: LocalActionName | "refresh" | null,
): LocalActions {
  const actions: LocalActions = {
    start: startAvailability(status),
    stop: stopAvailability(status),
    logs: logsAvailability(status),
    openApplication: openApplicationAddress(status),
  };
  if (busy === null) return actions;
  const wait = { isEnabled: false, reason: `Waiting for ${busy} to finish.` };
  return { ...actions, start: wait, stop: wait, logs: wait };
}

const headlines: Record<LocalState, string> = {
  stopped: "Stopped",
  queued: "Queued",
  paused: "Paused",
  starting: "Starting",
  ready: "Ready",
  failed: "Failed",
  unavailable: "Unavailable",
  external: "Running outside Pueue",
};

export function headlineFor(state: LocalState): string {
  return headlines[state];
}

/** The lines the Local tab draws, in order. Each is data the CLI gave, labelled. */
export function describeLocal(observation: LocalObservation): string[] {
  const { status } = observation;
  const lines = [`State: ${headlineFor(status.state)}`];
  if (status.reason !== undefined) lines.push(`Reason: ${status.reason}`);
  if (status.taskId !== undefined) lines.push(`Task: ${String(status.taskId)}`);
  if (status.httpsUrl !== undefined) lines.push(`HTTPS: ${status.httpsUrl}`);
  if (status.loopbackUrl !== undefined) {
    lines.push(`Loopback: ${status.loopbackUrl}`);
  }
  lines.push(`Checkout: ${status.checkoutPath}`);
  lines.push(`Observed: ${status.observedAt}`);
  if (!observation.isFromCli) lines.push("Source: this mod, not the CLI");
  return lines;
}

/** A key that changes whenever the observation a prompt would describe changes. */
export function localObservationKey(observation: LocalObservation): string {
  const { status } = observation;
  return `${status.state}@${status.observedAt}#${String(status.taskId ?? "")}`;
}

/** What a failed action printed, bounded so a long log cannot swamp the pane. */
export function boundOutput(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= maximumOutputCharacters) return trimmed;
  return `…${trimmed.slice(trimmed.length - maximumOutputCharacters)}`;
}
