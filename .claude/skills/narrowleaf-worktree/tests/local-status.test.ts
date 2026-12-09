import { describe, expect, test } from "claude-code/testing";

import type { LocalState, LocalStatus } from "../types";
import {
  availableActions,
  describeLocal,
  localStates,
  parseStatusOutput,
} from "../library/local-status";

const root = "/work/narrowleaf";
const observedAt = "2026-12-09T12:00:00.000Z";
const now = Date.parse(observedAt);

function status(
  state: LocalState,
  extra: Partial<LocalStatus> = {},
): LocalStatus {
  return { checkoutPath: root, state, observedAt, ...extra };
}

function parse(printed: unknown) {
  return parseStatusOutput(
    typeof printed === "string" ? printed : JSON.stringify(printed),
    root,
    now,
  );
}

type Row = {
  state: LocalState;
  extra: Partial<LocalStatus>;
  start: boolean;
  stop: boolean;
  logs: boolean;
  open: boolean;
};

const https = "https://nl-84.narrowleaf.localhost";

// What each state allows. Start only from stopped or failed; Stop and Logs only with a task;
// Open app only for a verified route (ready, external).
const rows: Row[] = [
  {
    state: "stopped",
    extra: {},
    start: true,
    stop: false,
    logs: false,
    open: false,
  },
  {
    state: "queued",
    extra: { taskId: 3 },
    start: false,
    stop: true,
    logs: true,
    open: false,
  },
  {
    state: "paused",
    extra: { taskId: 3, reason: "Paused in Pueue." },
    start: false,
    stop: true,
    logs: true,
    open: false,
  },
  {
    state: "starting",
    extra: { taskId: 3 },
    start: false,
    stop: true,
    logs: true,
    open: false,
  },
  {
    state: "ready",
    extra: { taskId: 3, httpsUrl: https },
    start: false,
    stop: true,
    logs: true,
    open: true,
  },
  {
    state: "failed",
    extra: { taskId: 3, taskEnded: true, reason: "The task ended: Failed." },
    start: true,
    stop: true,
    logs: true,
    open: false,
  },
  {
    state: "failed",
    extra: {
      taskId: 3,
      reason: "No route appeared inside the startup window.",
    },
    start: false,
    stop: true,
    logs: true,
    open: false,
  },
  {
    state: "unavailable",
    extra: { reason: "Pueue isn't answering." },
    start: false,
    stop: false,
    logs: false,
    open: false,
  },
  {
    state: "external",
    extra: { httpsUrl: https },
    start: false,
    stop: false,
    logs: false,
    open: true,
  },
];

describe("every state the CLI can report", () => {
  for (const row of rows) {
    const label = `${row.state}${row.extra.taskId === undefined ? "" : " with a task"}`;
    test(`${label}: the actions offered`, () => {
      const actions = availableActions(status(row.state, row.extra), null);
      expect(actions.start.isEnabled).toBe(row.start);
      expect(actions.stop.isEnabled).toBe(row.stop);
      expect(actions.logs.isEnabled).toBe(row.logs);
      expect(actions.openApplication.url !== null).toBe(row.open);
      for (const refused of [actions.start, actions.stop, actions.logs]) {
        // A disabled action always says why.
        expect(refused.isEnabled || refused.reason !== "").toBe(true);
      }
    });

    test(`${label}: what is shown is the CLI's state and reason`, () => {
      const observation = parse(status(row.state, row.extra));
      expect(observation.isFromCli).toBe(true);
      expect(observation.status.state).toBe(row.state);
      const lines = describeLocal(observation);
      expect(lines[0]).toMatch(/^State: /);
      if (row.extra.reason !== undefined) {
        expect(lines).toContain(`Reason: ${row.extra.reason}`);
      }
    });
  }

  test("every state is covered", () => {
    for (const state of localStates) {
      expect(rows.some((row) => row.state === state)).toBe(true);
    }
  });
});

describe("only one action runs at a time", () => {
  test("a running action disables the others", () => {
    const actions = availableActions(
      status("ready", { taskId: 3, httpsUrl: https }),
      "stop",
    );
    expect(actions.start.isEnabled).toBe(false);
    expect(actions.stop.isEnabled).toBe(false);
    expect(actions.logs.isEnabled).toBe(false);
    expect(actions.stop.reason).toMatch(/stop/);
  });
});

describe("output that is not a usable status", () => {
  const cases: [string, unknown, RegExp][] = [
    ["nothing at all", "", /printed nothing/],
    ["text", "Pueue exploded", /did not print one JSON object/],
    ["a JSON array", "[1,2]", /did not print one JSON object/],
    [
      "an unknown state",
      { ...status("ready"), state: "booting" },
      /unknown state/,
    ],
    ["no state", { checkoutPath: root, observedAt }, /unknown state/],
    ["no checkoutPath", { state: "ready", observedAt }, /lacks checkoutPath/],
    [
      "a taskId that is a string",
      { ...status("ready"), taskId: "3" },
      /wrong type/,
    ],
    [
      "a reason that is a number",
      { ...status("failed"), reason: 7 },
      /wrong type/,
    ],
    [
      "an address that is not a web address",
      { ...status("ready"), httpsUrl: "javascript:alert(1)" },
      /not a web address/,
    ],
    [
      "an address that is not an address",
      { ...status("external"), loopbackUrl: "localhost" },
      /not a web address/,
    ],
  ];
  for (const [name, printed, reason] of cases) {
    test(`${name} becomes unavailable with the reason`, () => {
      const observation = parse(printed);
      expect(observation.isFromCli).toBe(false);
      expect(observation.status.state).toBe("unavailable");
      expect(observation.status.reason).toMatch(reason);
      const actions = availableActions(observation.status, null);
      expect(actions.start.isEnabled).toBe(false);
      expect(actions.stop.isEnabled).toBe(false);
      expect(actions.logs.isEnabled).toBe(false);
      expect(describeLocal(observation)).toContain(
        "Source: this mod, not the CLI",
      );
    });
  }

  test("JSON that follows a warning line is still read", () => {
    const observation = parse(
      `warning: cache cold\n${JSON.stringify(status("stopped"))}`,
    );
    expect(observation.isFromCli).toBe(true);
    expect(observation.status.state).toBe("stopped");
  });

  test("the CLI's exit code never decides: unavailable JSON is shown as printed", () => {
    const observation = parse(
      status("unavailable", {
        reason: "Another folder runs a task with this label.",
      }),
    );
    expect(observation.isFromCli).toBe(true);
    expect(observation.status.reason).toBe(
      "Another folder runs a task with this label.",
    );
  });
});
