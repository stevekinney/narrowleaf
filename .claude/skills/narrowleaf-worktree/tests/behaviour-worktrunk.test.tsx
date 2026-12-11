import { expect, test } from "claude-code/testing";
import type { On } from "claude-code";

import {
  changesFrom,
  worktreeOfBranch,
} from "../hooks/behaviour/worktrunk-worktrees";
import { root, scriptHost } from "./support";

const made = "/work/agent-copies/try-1";
const listing = (branch: string) =>
  `worktree ${root}\nHEAD abc\nbranch refs/heads/main\n\nworktree ${made}\nHEAD def\nbranch refs/heads/${branch}\n`;

type World = { created: boolean; wtExit: number; removeExit: number };

/** A scripted machine: git facts, `wt`, and which files exist. */
function setup(on: On, world: World, existing: string[] = []) {
  const files = new Set([
    `${root}/.config/wt.toml`,
    `${root}/scripts/worktree-bootstrap.ts`,
    `${root}/scripts/worktree-dev.ts`,
    ...existing,
  ]);
  const host = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === `git -C ${root} rev-parse --show-toplevel`)
      return { stdout: `${root}\n` };
    if (line.includes("check-ref-format")) return {};
    if (line.includes("rev-parse --verify --quiet")) return { exitCode: 1 };
    if (line === "wt --version") return { stdout: "wt 1\n" };
    if (line.includes("worktree list --porcelain")) {
      return {
        stdout: world.created
          ? listing("try-1")
          : `worktree ${root}\nbranch refs/heads/main\n`,
      };
    }
    if (line.includes("switch --create")) {
      world.created = true;
      files.add(made);
      return { exitCode: world.wtExit, stderr: "hook failed" };
    }
    if (line.includes(" remove ")) {
      if (world.removeExit === 0) {
        world.created = false;
        files.delete(made);
      }
      return { exitCode: world.removeExit, stderr: "dirty" };
    }
    if (line.endsWith("rev-parse HEAD")) return { stdout: "def456\n" };
    if (line.includes("--git-common-dir")) return { stdout: `${root}/.git\n` };
    return undefined;
  });
  on("fs.exists", (_, event) => ({ value: files.has(event.path) }));
  return host;
}

const isolate = {
  name: "try-1",
  from: root,
  for: "agent",
  base: "fresh",
} as const;

test("an agent in this repository gets a Worktrunk worktree, hooks and all", async ($, on) => {
  const world = { created: false, wtExit: 0, removeExit: 0 };
  on("vcs.isolate", () => ({ path: "/engine", vcs: "git" }));
  const { calls } = setup(on, world);
  const answer = await $.vcs.isolate(isolate);
  expect(answer).toEqual({
    path: made,
    vcs: "worktrunk",
    branch: "try-1",
    revision: "def456",
  });
  const switched = calls.find((call) => call.argv.includes("switch"));
  expect(switched?.argv).toEqual([
    "wt",
    "-C",
    root,
    "switch",
    "--create",
    "try-1",
    "--no-cd",
  ]);
  // Never auto-approves the project's hooks.
  expect(switched?.argv).not.toContain("--yes");
});

test("falls back to the engine for a session, another repository, a head base or a missing wt", async ($, on) => {
  const world = { created: false, wtExit: 0, removeExit: 0 };
  on("vcs.isolate", () => ({ path: "/engine", vcs: "git" }));
  setup(on, world);
  expect(await $.vcs.isolate({ ...isolate, for: "session" })).toMatchObject({
    path: "/engine",
  });
  expect(await $.vcs.isolate({ ...isolate, base: "head" })).toMatchObject({
    path: "/engine",
  });
  expect(await $.vcs.isolate({ ...isolate, from: "/elsewhere" })).toMatchObject(
    { path: "/engine" },
  );
});

test("a missing wt leaves the engine's own worktree", async ($, on) => {
  const world = { created: false, wtExit: 0, removeExit: 0 };
  on("vcs.isolate", () => ({ path: "/engine", vcs: "git" }));
  const files = new Set([
    `${root}/.config/wt.toml`,
    `${root}/scripts/worktree-bootstrap.ts`,
    `${root}/scripts/worktree-dev.ts`,
  ]);
  scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === `git -C ${root} rev-parse --show-toplevel`)
      return { stdout: `${root}\n` };
    if (line.startsWith("wt")) return { error: "spawn wt ENOENT" };
    if (line.includes("worktree list")) return { stdout: `worktree ${root}\n` };
    if (line.includes("rev-parse --verify")) return { exitCode: 1 };
    return {};
  });
  on("fs.exists", (_, event) => ({ value: files.has(event.path) }));
  void world;
  expect(await $.vcs.isolate(isolate)).toMatchObject({ path: "/engine" });
});

test("a failed wt that left a worktree is cleaned up, then the engine makes its own", async ($, on) => {
  const world = { created: false, wtExit: 1, removeExit: 0 };
  on("vcs.isolate", () => ({ path: "/engine", vcs: "git" }));
  setup(on, world);
  expect(await $.vcs.isolate(isolate)).toMatchObject({ path: "/engine" });
  expect(world.created).toBe(false);
});

test("release removes through wt, so pre-remove stops the dev server, and ", async ($, on) => {
  const world = { created: true, wtExit: 0, removeExit: 0 };
  const { calls } = setup(on, world, [made]);
  const release = {
    path: made,
    name: "try-1",
    vcs: "worktrunk",
    isDiscard: false,
    reason: "the subagent ended",
  };
  expect(await $.vcs.release(release)).toEqual({ isReleased: true });
  const removed = calls.find((call) => call.argv.includes("remove"));
  expect(removed?.argv).toEqual([
    "wt",
    "-C",
    root,
    "remove",
    "try-1",
    "--foreground",
  ]);
});

test("a copy wt will not remove is kept with wt's words", async ($, on) => {
  const world = { created: true, wtExit: 0, removeExit: 1 };
  setup(on, world, [made]);
  const release = {
    path: made,
    name: "try-1",
    vcs: "worktrunk",
    isDiscard: false,
    reason: "the subagent ended",
  };
  expect(await $.vcs.release(release)).toEqual({ kept: "dirty" });
});

test("status lists changes and counts unpublished commits", async ($, on) => {
  scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line.includes("status --porcelain=v1 -z")) {
      return { stdout: " M a.ts\0?? b.ts\0R  new.ts\0old.ts\0" };
    }
    if (line.includes("rev-list --count")) return { stdout: "2\n" };
    if (line.endsWith("rev-parse HEAD")) return { stdout: "def456\n" };
    return undefined;
  });
  on("fs.exists", () => ({ value: true }));
  const status = await $.vcs.status({
    path: made,
    name: "try-1",
    vcs: "worktrunk",
  });
  expect(status).toEqual({
    changes: [
      { path: "a.ts", state: "modified" },
      { path: "b.ts", state: "untracked" },
      { path: "old.ts", state: "deleted" },
      { path: "new.ts", state: "added" },
    ],
    unpublished: 2,
    revision: "def456",
  });
});

test("the pure parsers", () => {
  expect(worktreeOfBranch(listing("try-1"), "try-1")).toBe(made);
  expect(worktreeOfBranch(listing("try-1"), "try-2")).toBeNull();
  expect(changesFrom("UU c.ts\0")).toEqual([
    { path: "c.ts", state: "conflict" },
  ]);
});
