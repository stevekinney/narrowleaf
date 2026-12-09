// Finds and ends processes a stopped Pueue task left behind. Pueue kills the task's own process, but
// the shell and dev server that pnpm started can outlive it in their own process group, still holding
// the checkout's dev port (documentation/decisions/0041-name-local-addresses-from-the-branch.md).
import { isAbsolute, relative } from "node:path";
import type { CheckoutIdentity } from "./checkout.ts";
import { runCommand, workingDirectoryOf, type Runner } from "./portless.ts";

export type Terminate = (pid: number, signal: "SIGTERM" | "SIGKILL") => void;

export const terminateProcess: Terminate = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
};

function numbers(text: string, prefix: string): number[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => Number.parseInt(line.slice(prefix.length), 10))
    .filter((value) => Number.isInteger(value) && value > 0);
}

/**
 * Processes listening on a TCP port, or null when `lsof` couldn't answer. `lsof` exits 1 with no
 * output when nothing listens, which is an answer; a missing binary or any other exit is not.
 */
export function listenersOnPort(
  port: number,
  run: Runner = runCommand,
): number[] | null {
  const result = run("lsof", [
    "-nP",
    `-iTCP:${String(port)}`,
    "-sTCP:LISTEN",
    "-Fp",
  ]);
  if (result.status === 0) return numbers(result.stdout, "p");
  return result.status === 1 && result.stdout.trim() === "" ? [] : null;
}

/** Every process and its group, from `ps`. */
export function processGroups(
  run: Runner = runCommand,
): { pid: number; group: number }[] {
  const result = run("ps", ["-axo", "pid=,pgid="]);
  if (result.status !== 0) return [];
  return result.stdout.split("\n").flatMap((line) => {
    const [pid, group] = line.trim().split(/\s+/).map(Number);
    return pid !== undefined && group !== undefined && pid > 0 && group > 0
      ? [{ pid, group }]
      : [];
  });
}

function isInside(folder: string, path: string): boolean {
  const difference = relative(folder, path);
  return (
    difference === "" ||
    (!difference.startsWith("..") && !isAbsolute(difference))
  );
}

/** True while the process exists and its working directory is inside the checkout. */
export function isInCheckout(
  identity: CheckoutIdentity,
  pid: number,
  run: Runner = runCommand,
): boolean {
  const folder = workingDirectoryOf(pid, run);
  return folder !== null && isInside(identity.path, folder);
}

/**
 * The processes to end: listeners on the dev port whose working directory is in this checkout, and
 * the members of their process groups that are in this checkout too. A process that can't be
 * inspected, or runs elsewhere, is left alone.
 */
export function strayProcesses(
  identity: CheckoutIdentity,
  run: Runner = runCommand,
): number[] {
  const inCheckout = (pid: number) => isInCheckout(identity, pid, run);
  const listeners = (listenersOnPort(identity.ports.dev, run) ?? []).filter(
    inCheckout,
  );
  if (listeners.length === 0) return [];
  const table = processGroups(run);
  const groups = new Set(
    table
      .filter((entry) => listeners.includes(entry.pid))
      .map((entry) => entry.group),
  );
  const members = table
    .filter((entry) => groups.has(entry.group))
    .map((entry) => entry.pid)
    .filter(inCheckout);
  return [...new Set([...listeners, ...members])];
}

type SweepOptions = {
  run: Runner;
  terminate: Terminate;
  wait: (milliseconds: number) => Promise<void>;
};

/** Ends this checkout's leftover processes, politely first. Returns how many it signalled. */
export async function sweepStrays(
  identity: CheckoutIdentity,
  options: SweepOptions,
): Promise<number> {
  const strays = strayProcesses(identity, options.run);
  for (const pid of strays) options.terminate(pid, "SIGTERM");
  if (strays.length === 0) return 0;
  await options.wait(3000);
  // Escalate for everything first found that is still alive and still in the checkout, even when
  // its listener has already exited, and re-check each one so a reused pid is never signalled.
  for (const pid of strays) {
    if (isInCheckout(identity, pid, options.run)) {
      options.terminate(pid, "SIGKILL");
    }
  }
  return strays.length;
}
