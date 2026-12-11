// Gives agents their worktrees through Worktrunk, so `.config/wt.toml` runs: the pre-start hook
// bootstraps the checkout (and its named local address) and the pre-remove hook stops its dev
// server. Only this repository, only an agent, only a fresh base: everything else, and every
// failure, is left to the engine's own Git worktree with `next(e)`.
import type {
  EngineInterface,
  PluginOptions,
  Register,
  VcsChange,
  VcsIsolateInput,
  VcsIsolateResult,
  VcsReleaseInput,
  VcsReleaseResult,
  VcsStatusInput,
  VcsStatusResult,
} from "claude-code";

type Engine = EngineInterface;
type On = Parameters<Register>[0];

/** The `vcs` label this module answers; `vcs.status` and `vcs.release` are matched on it. */
export const worktrunkLabel = "worktrunk";

const createTimeoutMs = 10 * 60 * 1000;
const quickTimeoutMs = 30 * 1000;

type Ran = { exitCode: number; stdout: string; stderr: string };

/** A command that could not start at all reads as exit code 127, as a shell would say it. */
async function run(
  $: Engine,
  argv: string[],
  cwd: string,
  timeoutMs = quickTimeoutMs,
): Promise<Ran> {
  try {
    const ran = await $.process.run(argv, { cwd, timeoutMs });
    return {
      exitCode: ran.exitCode,
      stdout: ran.stdout,
      stderr: ran.stderr,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exitCode: 127, stdout: "", stderr: message };
  }
}

async function git(
  $: Engine,
  directory: string,
  ...argv: string[]
): Promise<Ran> {
  return await run($, ["git", "-C", directory, ...argv], directory);
}

/** The checkout's top folder when it is this repository: Worktrunk's hooks and the dev scripts. */
async function repositoryRoot($: Engine, from: string): Promise<string | null> {
  const top = await git($, from, "rev-parse", "--show-toplevel");
  if (top.exitCode !== 0) return null;
  const root = top.stdout.trim();
  if (root === "") return null;
  const marks = [
    ".config/wt.toml",
    "scripts/worktree-bootstrap.ts",
    "scripts/worktree-dev.ts",
  ];
  for (const mark of marks) {
    if (!(await $.fs.exists(`${root}/${mark}`))) return null;
  }
  return root;
}

/** The folder Git has checked out for a branch, from `git worktree list --porcelain`. */
export function worktreeOfBranch(
  porcelain: string,
  branch: string,
): string | null {
  for (const block of porcelain.split("\n\n")) {
    const lines = block.split("\n");
    const path = lines.find((line) => line.startsWith("worktree "));
    const head = lines.find((line) => line.startsWith("branch "));
    if (path !== undefined && head === `branch refs/heads/${branch}`) {
      return path.slice("worktree ".length);
    }
  }
  return null;
}

async function findWorktree(
  $: Engine,
  root: string,
  branch: string,
): Promise<string | null> {
  const listed = await git($, root, "worktree", "list", "--porcelain");
  return listed.exitCode === 0 ? worktreeOfBranch(listed.stdout, branch) : null;
}

async function answerFor($: Engine, path: string, branch: string) {
  const head = await git($, path, "rev-parse", "HEAD");
  const revision = head.exitCode === 0 ? head.stdout.trim() : "";
  return {
    path,
    vcs: worktrunkLabel,
    branch,
    ...(revision === "" ? {} : { revision }),
  };
}

async function isCreatable($: Engine, root: string, name: string) {
  const valid = await git($, root, "check-ref-format", "--branch", name);
  if (valid.exitCode !== 0) return false;
  const taken = await git(
    $,
    root,
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${name}`,
  );
  if (taken.exitCode === 0) return false;
  const version = await run($, ["wt", "--version"], root);
  return version.exitCode === 0;
}

type NextIsolate = (event: VcsIsolateInput) => Promise<VcsIsolateResult>;

export async function isolateWithWorktrunk(
  $: Engine,
  event: VcsIsolateInput,
  next: NextIsolate,
): Promise<VcsIsolateResult> {
  if (event.for !== "agent") return await next(event);
  const root = await repositoryRoot($, event.from);
  if (root === null) return await next(event);

  // The same name is the same copy.
  const existing = await findWorktree($, root, event.name);
  if (existing !== null && (await $.fs.exists(existing))) {
    return await answerFor($, existing, event.name);
  }
  // `head` has no Worktrunk spelling this module can vouch for on a detached checkout.
  if (event.base !== "fresh") return await next(event);
  if (!(await isCreatable($, root, event.name))) return await next(event);

  // No `--yes`: a project hook nobody approved with `wt hook approvals add` must not run for an
  // agent, so Worktrunk refuses and the engine's own worktree is made instead.
  const made = await run(
    $,
    ["wt", "-C", root, "switch", "--create", event.name, "--no-cd"],
    root,
    createTimeoutMs,
  );
  const created = await findWorktree($, root, event.name);
  if (made.exitCode === 0 && created !== null) {
    return await answerFor($, created, event.name);
  }
  if (created === null) return await next(event);
  // Created, then failed (a hook): take it away so the engine can make its own, or, if it will
  // not go, use it rather than leave a copy the engine cannot make again.
  await run(
    $,
    [
      "wt",
      "-C",
      root,
      "remove",
      event.name,
      "--foreground",
      "-D",
      "--no-hooks",
    ],
    root,
    createTimeoutMs,
  );
  if ((await findWorktree($, root, event.name)) === null) {
    return await next(event);
  }
  return await answerFor($, created, event.name);
}

/** `git status --porcelain=v1 -z` as the engine's change list; a rename is a delete plus an add. */
export function changesFrom(output: string): VcsChange[] {
  const changes: VcsChange[] = [];
  const entries = output.split("\0");
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] ?? "";
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    const path = entry.slice(3);
    if (code === "??") changes.push({ path, state: "untracked" });
    else if (/U/.test(code) || code === "AA" || code === "DD") {
      changes.push({ path, state: "conflict" });
    } else if (/[RC]/.test(code)) {
      const original = entries[index + 1] ?? "";
      index += 1;
      if (code.includes("R") && original !== "") {
        changes.push({ path: original, state: "deleted" });
      }
      changes.push({ path, state: "added" });
    } else if (code.includes("D")) changes.push({ path, state: "deleted" });
    else if (code.includes("A")) changes.push({ path, state: "added" });
    else changes.push({ path, state: "modified" });
  }
  return changes;
}

async function status(
  $: Engine,
  event: VcsStatusInput,
): Promise<VcsStatusResult> {
  if (!(await $.fs.exists(event.path)))
    return { unknown: "the folder is gone" };
  const listed = await git($, event.path, "status", "--porcelain=v1", "-z");
  if (listed.exitCode !== 0)
    return { unknown: listed.stderr.trim() || "git status failed" };
  // Commits no remote has: what removing the copy would lose.
  const ahead = await git(
    $,
    event.path,
    "rev-list",
    "--count",
    "HEAD",
    "--not",
    "--remotes",
  );
  const unpublished = Number(ahead.stdout.trim());
  if (ahead.exitCode !== 0 || !Number.isInteger(unpublished)) {
    return {
      unknown: ahead.stderr.trim() || "could not count unpublished commits",
    };
  }
  const head = await git($, event.path, "rev-parse", "HEAD");
  const revision = head.exitCode === 0 ? head.stdout.trim() : "";
  return {
    changes: changesFrom(listed.stdout),
    unpublished,
    ...(revision === "" ? {} : { revision }),
  };
}

async function release(
  $: Engine,
  event: VcsReleaseInput,
): Promise<VcsReleaseResult> {
  // Releasing a copy that is already gone is released.
  if (!(await $.fs.exists(event.path))) return { isReleased: true };
  const common = await git(
    $,
    event.path,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  );
  const gitDirectory = common.stdout.trim();
  if (common.exitCode !== 0 || !gitDirectory.endsWith("/.git")) {
    return { kept: "could not find the repository the copy belongs to" };
  }
  const root = gitDirectory.slice(0, -"/.git".length);
  // Worktrunk's pre-remove hook stops the checkout's dev server. Without isDiscard it refuses a
  // dirty copy, which is the engine's own rule for a copy that read clean a moment ago.
  const flags = event.isDiscard ? ["--force", "-D"] : [];
  const removed = await run(
    $,
    ["wt", "-C", root, "remove", event.name, "--foreground", ...flags],
    root,
    createTimeoutMs,
  );
  if (removed.exitCode !== 0) {
    return { kept: removed.stderr.trim() || "wt remove failed" };
  }
  if (await $.fs.exists(event.path)) {
    return { kept: "wt remove finished but the folder is still there" };
  }
  return { isReleased: true };
}

export function registerWorktrunkWorktrees(
  on: On,
  _options: PluginOptions,
): void {
  on("vcs.isolate", { for: "agent" }, ($, event, next) =>
    isolateWithWorktrunk($, event, next),
  );
  on("vcs.status", { vcs: worktrunkLabel }, ($, event) => status($, event));
  on("vcs.release", { vcs: worktrunkLabel }, ($, event) => release($, event));
}
