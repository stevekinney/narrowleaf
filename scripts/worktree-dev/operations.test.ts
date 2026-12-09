import { describe, expect, it } from "vitest";
import {
  fakeWorld,
  identity,
  mine,
  other,
  routeFor,
  task,
  type Stray,
  type World,
} from "./fake-world.ts";
import {
  launchBlocker,
  launchInvocation,
  logsOperation,
  probeOperation,
  startOperation,
  stopOperation,
} from "./operations.ts";
import { signInTitle } from "./readiness.ts";

const killed = (world: World) =>
  world.commands.filter(([, verb]) => verb === "kill").map(([, , id]) => id);

describe("launchInvocation", () => {
  it("names the route, pins the port and keeps the dev server on loopback", () => {
    const { arguments: invocation } = launchInvocation(identity);
    const port = String(identity.ports.dev);
    expect(invocation[0]).toBe("topic.narrowleaf");
    expect(invocation).toContain("--app-port");
    expect(invocation[invocation.indexOf("--app-port") + 1]).toBe(port);
    expect(invocation.slice(-5)).toEqual([
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--strictPort",
    ]);
  });
});

describe("launchBlocker", () => {
  it("lets a launch go when nothing runs", async () => {
    const world = fakeWorld({});
    const blocker = await launchBlocker(identity, {
      insideTask: false,
      dependencies: world.dependencies,
    });
    expect(blocker).toBeNull();
  });

  it("refuses a foreground launch while the checkout's task runs", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)] });
    const blocker = await launchBlocker(identity, {
      insideTask: false,
      dependencies: world.dependencies,
    });
    expect(blocker).toContain("Not launching");
  });

  it("lets the checkout's own task launch itself", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)] });
    const blocker = await launchBlocker(identity, {
      insideTask: true,
      dependencies: world.dependencies,
    });
    expect(blocker).toBeNull();
  });

  it("still refuses inside the task when a route already serves the checkout", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    const blocker = await launchBlocker(identity, {
      insideTask: true,
      dependencies: world.dependencies,
    });
    expect(blocker).toContain("Not launching");
  });

  it("refuses when another checkout holds the port", async () => {
    const world = fakeWorld({
      routes: [routeFor(identity.ports.dev, other.path, 11)],
    });
    const blocker = await launchBlocker(identity, {
      insideTask: true,
      dependencies: world.dependencies,
    });
    expect(blocker).toContain("Not launching");
  });
});

describe("startOperation", () => {
  it("adds one immediate task labelled and rooted at the checkout", async () => {
    const world = fakeWorld({});
    const outcome = await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    expect(outcome.exitCode).toBe(0);
    const add = world.commands.find(([, verb]) => verb === "add") ?? [];
    expect(add).toContain("--immediate");
    expect(add[add.indexOf("--label") + 1]).toBe(identity.taskLabel);
    expect(add[add.indexOf("--working-directory") + 1]).toBe(identity.path);
    expect(add.slice(add.indexOf("--") + 1)).toEqual([
      "node",
      "scripts/worktree-dev.ts",
      "launch",
      "--task",
    ]);
  });

  it("returns the task it already owns instead of adding another", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)] });
    const outcome = await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.message).toContain("Task 5");
    expect(world.commands.some(([, verb]) => verb === "add")).toBe(false);
  });

  it("refuses when Pueue can't be asked", async () => {
    const world = fakeWorld({ pueueDown: true });
    const outcome = await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    expect(outcome.exitCode).toBe(1);
    expect(world.commands.some(([, verb]) => verb === "add")).toBe(false);
  });

  it("refuses over a server Pueue didn't start", async () => {
    const world = fakeWorld({
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    const outcome = await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("external");
  });

  it("won't add a second task next to one that is running but never became ready", async () => {
    const stale = {
      ...task(4, mine),
      status: {
        Running: { start: new Date(Date.now() - 600_000).toISOString() },
      },
    };
    const world = fakeWorld({ tasks: [stale] });
    const outcome = await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("Run stop, then start");
    const verbs = world.commands.map(([, verb]) => verb);
    expect(verbs).not.toContain("add");
    expect(verbs).not.toContain("remove");
  });

  it("two starts at once add one task, and the second reports the first's", async () => {
    const world = fakeWorld({});
    const [first, second] = await Promise.all([
      startOperation(identity, {
        wait: false,
        dependencies: world.dependencies,
      }),
      startOperation(identity, {
        wait: false,
        dependencies: world.dependencies,
      }),
    ]);
    const adds = world.commands.filter(([, verb]) => verb === "add");
    expect(adds).toHaveLength(1);
    expect([first.exitCode, second.exitCode]).toEqual([0, 0]);
    expect(
      [first.message, second.message].filter((message) =>
        message.startsWith("Started task"),
      ),
    ).toHaveLength(1);
  });

  it("applies --wait to a task that is already starting", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    let answers = 0;
    const dependencies = {
      ...world.dependencies,
      fetcher: () => {
        answers += 1;
        return Promise.resolve(
          answers < 3
            ? { status: 503, body: "" }
            : { status: 200, body: `<title>${signInTitle}</title>` },
        );
      },
    };
    const outcome = await startOperation(identity, {
      wait: true,
      dependencies,
    });
    expect(outcome).toMatchObject({ exitCode: 0 });
    expect(answers).toBeGreaterThanOrEqual(3);
    expect(world.commands.some(([, verb]) => verb === "add")).toBe(false);
  });

  it("fails --wait for an existing task that never becomes ready", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)] });
    let clock = Date.now();
    const dependencies = {
      ...world.dependencies,
      now: () => (clock += 30_000),
    };
    const outcome = await startOperation(identity, {
      wait: true,
      dependencies,
    });
    expect(outcome.exitCode).toBe(1);
  });

  it("replaces a finished task", async () => {
    const finished = {
      ...task(4, mine),
      status: { Done: { result: { Failed: 1 } } },
    };
    const world = fakeWorld({ tasks: [finished] });
    await startOperation(identity, {
      wait: false,
      dependencies: world.dependencies,
    });
    const verbs = world.commands.map(([, verb]) => verb);
    expect(verbs.indexOf("remove")).toBeLessThan(verbs.indexOf("add"));
  });
});

describe("stopOperation", () => {
  it("kills only this checkout's verified task", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine), task(6, other)],
      routes: [
        routeFor(identity.ports.dev, identity.path, 11),
        routeFor(identity.ports.dev + 1, other.path, 12),
      ],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(0);
    expect(killed(world)).toEqual(["5"]);
    expect(world.tasks.map((t) => t.id)).toEqual([6]);
    expect(world.routes.map((r) => r.pid)).toEqual([12]);
  });

  it("is safe to repeat when nothing is left", async () => {
    const world = fakeWorld({});
    const first = await stopOperation(identity, world.dependencies);
    const second = await stopOperation(identity, world.dependencies);
    expect([first.exitCode, second.exitCode]).toEqual([0, 0]);
    expect(killed(world)).toEqual([]);
  });

  it("does not claim success while the route is still registered", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
      removeRoutesOnKill: false,
    });
    const dependencies = {
      ...world.dependencies,
      now: (() => {
        let clock = Date.now();
        return () => (clock += 6000);
      })(),
    };
    const outcome = await stopOperation(identity, dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("still registered");
  });

  it("refuses when ownership is unavailable and kills nothing", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, other.path, 11)],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(killed(world)).toEqual([]);
  });

  it("won't stop a server outside Pueue", async () => {
    const world = fakeWorld({
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(killed(world)).toEqual([]);
  });
});

describe("stop and start share the checkout's lock", () => {
  it("a start during a stop waits, then adds its task after the old one is gone", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)] });
    const [stopped, started] = await Promise.all([
      stopOperation(identity, world.dependencies),
      startOperation(identity, {
        wait: false,
        dependencies: world.dependencies,
      }),
    ]);
    expect(stopped).toMatchObject({ exitCode: 0 });
    expect(stopped.message).toContain("Stopped task 5");
    expect(started.message).toContain("Started task");
    const verbs = world.commands.map(
      ([, verb, id]) => `${verb ?? ""}:${id ?? ""}`,
    );
    const removed = verbs.indexOf("remove:5");
    const added = verbs.findIndex((entry) => entry.startsWith("add"));
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(added).toBeGreaterThan(removed);
  });
});

describe("stopOperation when lsof can't answer", () => {
  it("fails instead of claiming there is nothing to stop", async () => {
    const world = fakeWorld({
      strays: [{ pid: 31, group: 900, cwd: identity.path }],
      lsofFails: true,
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("lsof didn't answer");
  });

  it("fails after stopping a task it can't confirm the port for", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)], lsofFails: true });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("couldn't check whether port");
  });

  it("still reports nothing to stop when lsof answers with no listeners", async () => {
    const world = fakeWorld({});
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome).toEqual({ exitCode: 0, message: "Nothing to stop." });
  });
});

describe("stopOperation confirms the task is gone", () => {
  const jumpingClock = (world: ReturnType<typeof fakeWorld>) => {
    let clock = Date.now();
    return { ...world.dependencies, now: () => (clock += 3000) };
  };

  it("fails when Pueue won't kill the task", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)], killFails: true });
    const outcome = await stopOperation(identity, jumpingClock(world));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("wouldn't kill task 5");
  });

  it("fails when the task is still running after the deadline", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)], neverFinishes: true });
    const outcome = await stopOperation(identity, jumpingClock(world));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("still running");
  });

  it("fails when the finished task can't be removed", async () => {
    const world = fakeWorld({ tasks: [task(5, mine)], removeFails: true });
    const outcome = await stopOperation(identity, jumpingClock(world));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("wouldn't remove task 5");
  });

  it("clears a finished task without trying to kill it", async () => {
    const finished = {
      ...task(5, mine),
      status: { Done: { result: { Failed: 1 } } },
    };
    const world = fakeWorld({ tasks: [finished] });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(0);
    expect(killed(world)).toEqual([]);
  });
});

describe("stopOperation without Pueue or a task", () => {
  it("succeeds when nothing holds the route or the port, so a removal isn't blocked", async () => {
    const world = fakeWorld({ pueueDown: true });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(0);
    expect(killed(world)).toEqual([]);
  });

  it("refuses, and signals nothing, when a process holds the port and Pueue is down", async () => {
    const world = fakeWorld({
      pueueDown: true,
      strays: [{ pid: 31, group: 900, cwd: identity.path }],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("process 31");
    expect(world.signalled).toEqual([]);
  });

  it("refuses, and signals nothing, for a server this checkout runs outside Pueue", async () => {
    const world = fakeWorld({
      strays: [{ pid: 31, group: 900, cwd: identity.path }],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(world.signalled).toEqual([]);
  });

  it("refuses when another checkout holds the route", async () => {
    const world = fakeWorld({
      pueueDown: true,
      routes: [routeFor(identity.ports.dev, other.path, 11)],
    });
    expect((await stopOperation(identity, world.dependencies)).exitCode).toBe(
      1,
    );
  });
});

describe("stopOperation leftovers of a stopped task", () => {
  const listener = (pid: number, cwd: string): Stray => ({
    pid,
    group: 900,
    cwd,
  });
  const member = (pid: number, cwd: string): Stray => ({
    pid,
    group: 900,
    cwd,
    listens: false,
  });

  it("ends the listener and the group members that are inside the checkout", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [
        listener(31, identity.path),
        member(32, `${identity.path}/applications/web`),
      ],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(0);
    expect(world.signalled).toEqual(["SIGTERM:31", "SIGTERM:32"]);
  });

  it("spares a group member that runs somewhere else", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [listener(31, identity.path), member(32, other.path)],
    });
    await stopOperation(identity, world.dependencies);
    expect(world.signalled).toEqual(["SIGTERM:31"]);
  });

  it("spares a folder that only shares this checkout's name as a prefix", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [
        listener(31, identity.path),
        member(32, `${identity.path}-sibling`),
      ],
    });
    await stopOperation(identity, world.dependencies);
    expect(world.signalled).toEqual(["SIGTERM:31"]);
  });

  it("leaves a listener from another checkout alone and says the port is held", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [listener(41, other.path)],
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(world.signalled).toEqual([]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("still listens");
  });

  it("escalates for a group member that ignores SIGTERM after its listener has exited", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [listener(31, identity.path), member(32, identity.path)],
    });
    const cooperative = {
      ...world.dependencies,
      terminate: (pid: number, signal: "SIGTERM" | "SIGKILL") => {
        world.signalled.push(`${signal}:${String(pid)}`);
        const exits = signal === "SIGKILL" || pid === 31;
        const at = world.strays.findIndex((stray) => stray.pid === pid);
        if (exits && at !== -1) world.strays.splice(at, 1);
      },
    };
    const outcome = await stopOperation(identity, cooperative);
    expect(world.signalled).toEqual(["SIGTERM:31", "SIGTERM:32", "SIGKILL:32"]);
    expect(outcome.exitCode).toBe(0);
  });

  it("escalates to SIGKILL for a process that ignores SIGTERM", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      strays: [listener(31, identity.path)],
    });
    const stubborn = {
      ...world.dependencies,
      terminate: (pid: number, signal: "SIGTERM" | "SIGKILL") => {
        world.signalled.push(`${signal}:${String(pid)}`);
        if (signal === "SIGKILL") world.strays.splice(0);
      },
    };
    const outcome = await stopOperation(identity, stubborn);
    expect(world.signalled).toEqual(["SIGTERM:31", "SIGKILL:31"]);
    expect(outcome.exitCode).toBe(0);
  });
});

describe("logsOperation", () => {
  it("reads only this checkout's task", () => {
    const world = fakeWorld({ tasks: [task(5, mine), task(6, other)] });
    const outcome = logsOperation(identity, 50, world.dependencies.run);
    expect(outcome).toEqual({ exitCode: 0, message: "log of 5" });
  });

  it("says so when the checkout has no task", () => {
    const world = fakeWorld({ tasks: [task(6, other)] });
    expect(logsOperation(identity, 50, world.dependencies.run).exitCode).toBe(
      1,
    );
  });

  it("refuses when two live tasks are ambiguous", () => {
    const world = fakeWorld({ tasks: [task(5, mine), task(6, mine)] });
    expect(
      logsOperation(identity, 50, world.dependencies.run).message,
    ).toContain("ambiguous");
  });
});

describe("probeOperation", () => {
  it("passes for an owned route that answers the sign-in page", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    expect((await probeOperation(identity, world.dependencies)).exitCode).toBe(
      0,
    );
  });

  it("fails with no route", async () => {
    const world = fakeWorld({});
    const outcome = await probeOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(1);
  });

  it("fails on a route another checkout runs", async () => {
    const world = fakeWorld({
      routes: [routeFor(identity.ports.dev, other.path, 11)],
    });
    expect((await probeOperation(identity, world.dependencies)).exitCode).toBe(
      1,
    );
  });

  it("fails for a server outside Pueue whose page answers 503", async () => {
    const world = fakeWorld({
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    const dependencies = {
      ...world.dependencies,
      fetcher: () => Promise.resolve({ status: 503, body: "" }),
    };
    const outcome = await probeOperation(identity, dependencies);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.message).toContain("503");
  });

  it("fails when the sign-in page redirects", async () => {
    const world = fakeWorld({
      tasks: [task(5, mine)],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    const dependencies = {
      ...world.dependencies,
      fetcher: () =>
        Promise.resolve({ status: 302, body: "", location: "/elsewhere" }),
    };
    expect((await probeOperation(identity, dependencies)).exitCode).toBe(1);
  });
});
