import { describe, expect, it } from "vitest";
import { checkoutIdentity } from "./checkout.ts";
import type { Route } from "./portless.ts";
import type { PueueTask, TaskKind } from "./pueue.ts";
import {
  deriveStatus,
  startupWindowInMilliseconds,
  type Observations,
} from "./status.ts";

const identity = checkoutIdentity({ branch: "topic" });
const now = Date.parse("2026-12-09T20:00:00Z");

const route: Route = {
  hostname: "topic.narrowleaf.localhost",
  url: "https://topic.narrowleaf.localhost",
  port: identity.ports.dev,
  pid: 10,
  registeredAt: 1,
};

function task(kind: TaskKind, overrides: Partial<PueueTask> = {}): PueueTask {
  return {
    id: 7,
    label: identity.taskLabel,
    path: identity.path,
    kind,
    startedAt: now - 5000,
    outcome: kind === "done" ? "failed (exit 1)" : null,
    ...overrides,
  };
}

function observe(overrides: Partial<Observations>): Observations {
  return {
    identity,
    now,
    tasks: [],
    routes: { ok: true, routes: [] },
    ownership: { state: "none" },
    probe: null,
    ...overrides,
  };
}

const owned = { state: "owned", route } as const;
const sliceOf = (kinds: TaskKind[]) => kinds.map((kind) => task(kind));

describe("deriveStatus", () => {
  it("stamps the checkout and the time", () => {
    const status = deriveStatus(observe({}));
    expect(status.checkoutPath).toBe(identity.path);
    expect(status.observedAt).toBe("2026-12-09T20:00:00.000Z");
  });

  it("is stopped with no task and no route", () => {
    expect(deriveStatus(observe({})).state).toBe("stopped");
  });

  it("is unavailable when Pueue can't be asked", () => {
    const status = deriveStatus(observe({ tasks: null }));
    expect(status).toMatchObject({
      state: "unavailable",
      reason: "Pueue isn't answering.",
    });
  });

  it("is unavailable when routes can't be listed, never stopped", () => {
    const status = deriveStatus(
      observe({ routes: { ok: false, reason: "Portless is down." } }),
    );
    expect(status).toMatchObject({
      state: "unavailable",
      reason: "Portless is down.",
    });
  });

  it.each(["unverifiable", "conflict"] as const)(
    "is unavailable when ownership is %s",
    (state) => {
      const status = deriveStatus(
        observe({ ownership: { state, reason: "Can't tell." } }),
      );
      expect(status).toMatchObject({
        state: "unavailable",
        reason: "Can't tell.",
      });
    },
  );

  it("is external for a verified route no Pueue task started", () => {
    const status = deriveStatus(observe({ ownership: owned }));
    expect(status).toMatchObject({
      state: "external",
      httpsUrl: route.url,
      loopbackUrl: `http://localhost:${String(identity.ports.dev)}`,
    });
    expect(status.taskId).toBeUndefined();
  });

  it("is external with the probe's reason when the page doesn't answer", () => {
    const status = deriveStatus(
      observe({
        ownership: owned,
        probe: { ok: false, reason: "GET /sign-in answered 503, not 200." },
      }),
    );
    expect(status).toMatchObject({
      state: "external",
      reason: "GET /sign-in answered 503, not 200.",
    });
  });

  it("is queued for a queued task", () => {
    expect(deriveStatus(observe({ tasks: sliceOf(["queued"]) }))).toMatchObject(
      {
        state: "queued",
        taskId: 7,
      },
    );
  });

  it.each([
    ["paused", "Paused in Pueue."],
    ["stashed", "Stashed in Pueue."],
  ] as const)("shows a %s task as paused with its reason", (kind, reason) => {
    expect(deriveStatus(observe({ tasks: sliceOf([kind]) }))).toMatchObject({
      state: "paused",
      reason,
    });
  });

  it("is ready for a running task with an owned route and a passing probe", () => {
    const status = deriveStatus(
      observe({
        tasks: sliceOf(["running"]),
        ownership: owned,
        probe: { ok: true },
      }),
    );
    expect(status).toMatchObject({
      state: "ready",
      taskId: 7,
      httpsUrl: route.url,
    });
  });

  it("is starting while the probe fails inside the startup window", () => {
    const status = deriveStatus(
      observe({
        tasks: sliceOf(["running"]),
        ownership: owned,
        probe: { ok: false, reason: "GET /sign-in answered 502, not 200." },
      }),
    );
    expect(status.state).toBe("starting");
  });

  it("is starting while no route exists yet inside the window", () => {
    expect(deriveStatus(observe({ tasks: sliceOf(["running"]) })).state).toBe(
      "starting",
    );
  });

  it("is failed when the window expires without a route", () => {
    const status = deriveStatus(
      observe({
        tasks: [
          task("running", {
            startedAt: now - startupWindowInMilliseconds - 1,
          }),
        ],
      }),
    );
    expect(status).toMatchObject({
      state: "failed",
      reason: "No route appeared inside the startup window.",
    });
  });

  it("is failed with the probe's reason when the window expires on a bad page", () => {
    const status = deriveStatus(
      observe({
        tasks: [
          task("running", { startedAt: now - startupWindowInMilliseconds - 1 }),
        ],
        ownership: owned,
        probe: { ok: false, reason: 'The page title was "Oops".' },
      }),
    );
    expect(status).toMatchObject({
      state: "failed",
      reason: 'The page title was "Oops".',
    });
  });

  it("is failed for a task that ended, with how it ended", () => {
    const status = deriveStatus(observe({ tasks: sliceOf(["done"]) }));
    expect(status).toMatchObject({
      state: "failed",
      taskId: 7,
      taskEnded: true,
      reason: "The task ended: failed (exit 1).",
    });
  });

  it("uses the most recent finished task", () => {
    const status = deriveStatus(
      observe({
        tasks: [
          task("done", { id: 3, outcome: "killed" }),
          task("done", { id: 9, outcome: "failed (exit 2)" }),
        ],
      }),
    );
    expect(status).toMatchObject({ taskId: 9 });
  });

  it("ignores another checkout's task", () => {
    const status = deriveStatus(
      observe({
        tasks: [
          task("running", { label: "narrowleaf-00000000", path: "/elsewhere" }),
        ],
      }),
    );
    expect(status.state).toBe("stopped");
  });

  it("is unavailable when this label runs in another folder", () => {
    const status = deriveStatus(
      observe({ tasks: [task("running", { path: "/elsewhere" })] }),
    );
    expect(status.state).toBe("unavailable");
  });

  it("is unavailable when two live tasks claim the checkout", () => {
    const status = deriveStatus(
      observe({
        tasks: [task("running", { id: 1 }), task("running", { id: 2 })],
      }),
    );
    expect(status.state).toBe("unavailable");
  });

  it("notes that the route predates a branch switch without changing the state", () => {
    const stale = { ...route, hostname: "old-branch.narrowleaf.localhost" };
    const status = deriveStatus(
      observe({
        tasks: sliceOf(["running"]),
        ownership: { state: "owned", route: stale },
        probe: { ok: true },
      }),
    );
    expect(status.state).toBe("ready");
    expect(status.reason).toContain("old-branch.narrowleaf.localhost");
    expect(status.reason).toContain("topic.narrowleaf.localhost");
  });

  it("adds no note when the route matches the branch", () => {
    const status = deriveStatus(
      observe({
        tasks: sliceOf(["running"]),
        ownership: owned,
        probe: { ok: true },
      }),
    );
    expect(status.reason).toBeUndefined();
  });
});
