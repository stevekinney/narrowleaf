// A stateful stand-in for Pueue, Portless, lsof and ps, shared by the operation tests. It records
// every command it is given and every signal it is asked to send.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutIdentity } from "./checkout.ts";
import type { Route, Runner, RunResult } from "./portless.ts";
import { signInTitle } from "./readiness.ts";
import type { Dependencies } from "./status.ts";

export const identity = checkoutIdentity({ branch: "topic" });
export const other = {
  path: "/some/other/checkout",
  label: "narrowleaf-aaaaaaaa",
};
export const mine = { path: identity.path, label: identity.taskLabel };

export type Stray = {
  pid: number;
  group: number;
  cwd: string;
  /** False for a member of the process group that holds no port. */
  listens?: boolean;
};

export type FakeTask = {
  id: number;
  label: string;
  path: string;
  status: Record<string, unknown>;
  command: string;
};

type FakeRoute = Route & { cwd: string };

export type WorldOptions = {
  tasks?: FakeTask[];
  routes?: FakeRoute[];
  pueueDown?: boolean;
  removeRoutesOnKill?: boolean;
  /** `pueue kill` fails. */
  killFails?: boolean;
  /** `lsof` can't run, as when it isn't installed. */
  lsofFails?: boolean;
  /** `pueue kill` succeeds, but the task never finishes. */
  neverFinishes?: boolean;
  /** `pueue remove` fails. */
  removeFails?: boolean;
  /** Processes left behind after a kill: they listen on the checkout's port. */
  strays?: Stray[];
};

const none: RunResult = { status: 1, stdout: "" };
const ok = (stdout = ""): RunResult => ({ status: 0, stdout });

export function task(
  id: number,
  owner: { path: string; label: string },
): FakeTask {
  return {
    id,
    label: owner.label,
    path: owner.path,
    command: "node scripts/worktree-dev.ts launch --task",
    status: { Running: { start: new Date().toISOString() } },
  };
}

export const routeFor = (
  port: number,
  cwd: string,
  pid: number,
): FakeRoute => ({
  hostname: "topic.narrowleaf.localhost",
  url: "https://topic.narrowleaf.localhost",
  port,
  pid,
  registeredAt: 1,
  cwd,
});

type State = {
  options: WorldOptions;
  tasks: FakeTask[];
  routes: FakeRoute[];
  strays: Stray[];
  nextId: number;
};

function addTask(state: State, commandArguments: string[]): RunResult {
  const at = (flag: string) =>
    commandArguments[commandArguments.indexOf(flag) + 1] ?? "";
  const id = state.nextId++;
  state.tasks.push({
    id,
    label: at("--label"),
    path: at("--working-directory"),
    command: commandArguments
      .slice(commandArguments.indexOf("--") + 1)
      .join(" "),
    status: { Running: { start: new Date().toISOString() } },
  });
  return ok(`${String(id)}\n`);
}

function killTask(state: State, id: number): RunResult {
  if (state.options.killFails === true) return none;
  if (state.options.neverFinishes === true) return ok();
  const found = state.tasks.find((t) => t.id === id);
  if (found !== undefined) found.status = { Done: { result: "Killed" } };
  if (state.options.removeRoutesOnKill !== false) {
    state.routes.splice(
      0,
      state.routes.length,
      ...state.routes.filter((r) => r.cwd !== found?.path),
    );
  }
  return ok();
}

function pueue(state: State, commandArguments: string[]): RunResult {
  if (state.options.pueueDown === true) return none;
  const [verb] = commandArguments;
  const id = Number(commandArguments[1]);
  switch (verb) {
    case "status":
      return ok(
        JSON.stringify({
          tasks: Object.fromEntries(state.tasks.map((t) => [String(t.id), t])),
        }),
      );
    case "add":
      return addTask(state, commandArguments);
    case "kill":
      return killTask(state, id);
    case "remove":
      if (state.options.removeFails === true) return none;
      state.tasks.splice(
        0,
        state.tasks.length,
        ...state.tasks.filter((t) => t.id !== id),
      );
      return ok();
    case "log":
      return ok(`log of ${commandArguments.at(-1) ?? ""}`);
    default:
      return none;
  }
}

function lsof(state: State, commandArguments: string[]): RunResult {
  if (state.options.lsofFails === true) return { status: null, stdout: "" };
  if (commandArguments.some((a) => a.startsWith("-iTCP"))) {
    const listening = state.strays
      .filter((stray) => stray.listens !== false)
      .map((stray) => `p${String(stray.pid)}`);
    return {
      status: listening.length === 0 ? 1 : 0,
      stdout: listening.join("\n"),
    };
  }
  const pid = Number(commandArguments[2]);
  const folder =
    state.routes.find((entry) => entry.pid === pid)?.cwd ??
    state.strays.find((entry) => entry.pid === pid)?.cwd;
  return folder === undefined
    ? none
    : ok(`p${String(pid)}\nfcwd\nn${folder}\n`);
}

function runner(state: State, commands: string[][]): Runner {
  return (command, commandArguments) => {
    const name = command.split("/").at(-1) ?? command;
    commands.push([name, ...commandArguments]);
    if (name === "pueue") return pueue(state, commandArguments);
    if (name === "portless") {
      return ok(
        commandArguments[0] === "list"
          ? JSON.stringify({ routes: state.routes })
          : "{}",
      );
    }
    if (name === "lsof") return lsof(state, commandArguments);
    if (name === "ps") {
      return ok(
        state.strays
          .map((s) => `${String(s.pid)} ${String(s.group)}`)
          .join("\n"),
      );
    }
    return none;
  };
}

export function fakeWorld(options: WorldOptions) {
  const state: State = {
    options,
    tasks: options.tasks ?? [],
    routes: options.routes ?? [],
    strays: options.strays ?? [],
    nextId: 100,
  };
  const signalled: string[] = [];
  const commands: string[][] = [];
  const dependencies: Dependencies = {
    run: runner(state, commands),
    now: () => Date.now(),
    // Each world has its own lock folder, so test files running side by side never share a lock.
    lockDirectory: mkdtempSync(join(tmpdir(), "narrowleaf-lock-test-")),
    wait: () => Promise.resolve(),
    terminate: (pid, signal) => {
      signalled.push(`${signal}:${String(pid)}`);
      const at = state.strays.findIndex((stray) => stray.pid === pid);
      if (at !== -1) state.strays.splice(at, 1);
    },
    fetcher: () =>
      Promise.resolve({ status: 200, body: `<title>${signInTitle}</title>` }),
  };
  const { tasks, routes, strays } = state;
  return { tasks, routes, commands, dependencies, signalled, strays };
}

export type World = ReturnType<typeof fakeWorld>;
