// A lock for one checkout's "look for a task, then add one", shared by every CLI process. Without it
// the Local pane and a terminal can both see no task and both add one, and the checkout then has two
// live tasks that `stop` refuses to touch. `mkdir` is atomic, so the directory is the lock.
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CheckoutIdentity } from "./checkout.ts";

/** A lock held longer than this is treated as abandoned, even if its process still exists. */
const abandonedAfterMilliseconds = 60_000;
const giveUpAfterMilliseconds = 30_000;
const retryInMilliseconds = 50;

export type LockOptions = {
  /** Where lock folders live. Tests give each run its own. */
  directory?: string;
  wait?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};

export type LockResult<Value> =
  { acquired: true; value: Value } | { acquired: false };

type Holder = { pid: number; at: number };

function lockPath(identity: CheckoutIdentity, directory: string): string {
  const key = createHash("sha256").update(identity.path).digest("hex");
  return join(directory, `narrowleaf-start-${key.slice(0, 16)}.lock`);
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists but isn't ours; ESRCH means it is gone.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readHolder(path: string): Holder | null {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(join(path, "holder"), "utf8"),
    );
    const record = parsed as Partial<Holder>;
    return typeof record.pid === "number" && typeof record.at === "number"
      ? { pid: record.pid, at: record.at }
      : null;
  } catch {
    return null;
  }
}

/** A lock whose holder is gone, or that has been held for too long. A half-made lock isn't stale yet. */
function isAbandoned(path: string, now: number): boolean {
  const holder = readHolder(path);
  if (holder === null) return false;
  return (
    !processExists(holder.pid) || now - holder.at > abandonedAfterMilliseconds
  );
}

function tryTake(path: string, now: number): boolean {
  try {
    mkdirSync(path);
  } catch {
    return false;
  }
  writeFileSync(
    join(path, "holder"),
    JSON.stringify({ pid: process.pid, at: now }),
  );
  return true;
}

/** Moves an abandoned lock aside in one step, so only one waiter clears it. */
function clearAbandoned(path: string): void {
  const aside = `${path}.${String(process.pid)}.abandoned`;
  try {
    renameSync(path, aside);
    rmSync(aside, { recursive: true, force: true });
  } catch {
    // Someone else cleared it first.
  }
}

const sleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Runs `work` while holding this checkout's lock, or reports that it couldn't get it in time. */
export async function withCheckoutLock<Value>(
  identity: CheckoutIdentity,
  work: () => Promise<Value>,
  options: LockOptions = {},
): Promise<LockResult<Value>> {
  const path = lockPath(identity, options.directory ?? tmpdir());
  const now = options.now ?? (() => Date.now());
  const pause = options.wait ?? sleep;
  const deadline = now() + giveUpAfterMilliseconds;
  while (!tryTake(path, now())) {
    if (isAbandoned(path, now())) clearAbandoned(path);
    else if (now() >= deadline) return { acquired: false };
    else await pause(retryInMilliseconds);
  }
  try {
    return { acquired: true, value: await work() };
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}
