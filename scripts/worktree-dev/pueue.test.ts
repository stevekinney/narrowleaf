import { describe, expect, it } from "vitest";
import {
  fakeEnvironment,
  fakeWorld,
  identity,
  mine,
  routeFor,
  task,
} from "./fake-world.ts";
import { logsOperation, startOperation, stopOperation } from "./operations.ts";
import { credentialNames, parseGroups, taskGroup } from "./pueue.ts";

const start = async (world: ReturnType<typeof fakeWorld>) =>
  await startOperation(identity, {
    wait: false,
    dependencies: world.dependencies,
  });

describe("the dev task's group", () => {
  it("is created with no limit and holds the new task", async () => {
    const world = fakeWorld({});
    expect((await start(world)).exitCode).toBe(0);
    expect(world.groups.get(taskGroup)).toBe(0);
    expect(world.tasks.map((t) => t.group)).toEqual([taskGroup]);
  });

  it("loses its limit when someone gave it one", async () => {
    const world = fakeWorld({ groups: { default: 1, [taskGroup]: 1 } });
    expect((await start(world)).exitCode).toBe(0);
    expect(world.groups.get(taskGroup)).toBe(0);
  });

  it("is used as it is when it already exists, without being added again", async () => {
    const world = fakeWorld({ groups: { default: 1, [taskGroup]: 0 } });
    expect((await start(world)).exitCode).toBe(0);
    const verbs = world.commands.map((command) =>
      command.slice(1, 3).join(" "),
    );
    expect(verbs).not.toContain("group add");
    expect(verbs).not.toContain("parallel --group");
  });

  it("still finds, reads and stops a task started in default before the group existed", async () => {
    const legacy = { ...task(5, mine), group: "default" };
    const world = fakeWorld({
      tasks: [legacy],
      routes: [routeFor(identity.ports.dev, identity.path, 11)],
    });
    expect(logsOperation(identity, 10, world.dependencies.run)).toEqual({
      exitCode: 0,
      message: "log of 5",
    });
    const outcome = await stopOperation(identity, world.dependencies);
    expect(outcome.exitCode).toBe(0);
    expect(world.tasks).toEqual([]);
  });
});

describe("parseGroups", () => {
  it("reads each group's limit from `pueue group --json`", () => {
    const text = JSON.stringify({
      default: { status: "Running", parallel_tasks: 1 },
      [taskGroup]: { status: "Running", parallel_tasks: 0 },
    });
    expect(parseGroups(text)).toEqual(
      new Map([
        ["default", 1],
        [taskGroup, 0],
      ]),
    );
  });

  it("returns null for text that isn't JSON", () => {
    expect(parseGroups("Connection refused")).toBeNull();
  });
});

describe("the dev task's environment", () => {
  it("names every credential-looking variable, whatever its case", () => {
    expect(credentialNames(fakeEnvironment)).toEqual([
      "DATABASE_PASSWORD",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "LINEAR_API_KEY",
      "SIGNING_SECRET",
      "github_token",
    ]);
  });

  it("keeps credentials out of the task Pueue stores, and keeps the rest", async () => {
    const world = fakeWorld({});
    await start(world);
    const [added] = world.tasks;
    expect(added?.unset).toEqual(credentialNames(fakeEnvironment));
    expect(added?.unset).not.toContain("PATH");
    expect(added?.unset).not.toContain("HOME");
  });

  it("unsets nothing when nothing looks like a credential", async () => {
    const world = fakeWorld({});
    world.dependencies.environment = { PATH: "/usr/bin", HOME: "/Users/x" };
    await start(world);
    expect(world.tasks[0]?.unset).toEqual([]);
  });
});
