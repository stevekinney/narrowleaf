import { expect, test, type TestBody } from "claude-code/testing";

import { describeSettled, settledChecks } from "../hooks/session/poll-checks";
import type { PullRequestRow } from "../types";
import { scriptHost, type Reply } from "./support";

// These tests run once register.tsx calls startCheckPolling from its session.start hook, and
// registerStopServer for session.end (see the report).
const listUrl = "repos/example/narrowleaf/pulls?state=open&per_page=50";

function row(
  number: number,
  state: "pending" | "passing" | "failing" | "none",
) {
  return {
    number,
    checks: { headSha: `sha-${String(number)}`, state, failing: [] },
  } as unknown as PullRequestRow;
}

test("only pending to passing or failing is news", () => {
  const known = new Map([
    [1, "pending"],
    [2, "pending"],
    [3, "passing"],
  ]);
  const settled = settledChecks(known, [
    row(1, "passing"),
    row(2, "pending"),
    row(3, "failing"),
    row(4, "failing"),
  ]);
  expect(settled).toEqual([{ number: 1, state: "passing" }]);
  expect(describeSettled(settled)).toBe("#1 checks passing");
  expect(
    describeSettled([
      { number: 59, state: "passing" },
      { number: 61, state: "failing" },
    ]),
  ).toBe("#59 checks passing · #61 checks failing");
});

function pull(number: number) {
  return {
    number,
    title: `Change ${String(number)}`,
    html_url: `https://github.com/example/narrowleaf/pull/${String(number)}`,
    draft: false,
    head: { sha: `sha-${String(number)}`, ref: `branch-${String(number)}` },
  };
}

function checkRuns(status: string, conclusion: string | null): Reply {
  return {
    stdout: JSON.stringify({
      total_count: 1,
      check_runs: [{ name: "lint", status, conclusion }],
    }),
  };
}

function polling(on: Parameters<typeof scriptHost>[0]) {
  const world = {
    checks: checkRuns("in_progress", null),
    isThrottled: false,
    lists: 0,
  };
  const host = scriptHost(on, (argv) => {
    if (argv[0] !== "gh") return undefined;
    const line = argv.join(" ");
    if (line.includes(listUrl)) {
      world.lists += 1;
      return world.isThrottled
        ? {
            exitCode: 1,
            stdout:
              'HTTP/2.0 403 Forbidden\r\n\r\n{"message":"API rate limit exceeded"}',
            stderr: "gh: API rate limit exceeded (HTTP 403)",
          }
        : {
            stdout: `HTTP/2.0 200 OK\r\nEtag: W/"1"\r\n\r\n${JSON.stringify([pull(59)])}`,
          };
    }
    if (line.includes("check-runs")) return world.checks;
    if (argv.includes("graphql")) {
      return {
        stdout: JSON.stringify({
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [],
                },
              },
            },
          },
        }),
      };
    }
    return { exitCode: 1, stderr: `unexpected gh call: ${line}` };
  });
  const toasts: (string | undefined)[] = [];
  const clips: unknown[] = [];
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  on("ui.toast", (_, event) => {
    toasts.push(event.text);
    return { value: undefined };
  });
  on("audio.play", (_, event) => {
    clips.push(event.clip);
    return { value: undefined };
  });
  on("fs.exists", () => ({ value: true }));
  on("ui.log", () => ({ value: undefined }));
  on("session.end", (_, event) => ({ sessionId: event.sessionId }));
  return { ...host, world, toasts, clips };
}

async function open($: Parameters<TestBody>[0]) {
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
}

test("a pending run that passes toasts once with the chime, a minute after it was seen", async ($, on) => {
  const { clock, world, toasts, clips } = polling(on);
  await open($);
  await clock.advance(60_000);
  expect(toasts.filter((text) => text?.includes("checks"))).toEqual([]);
  world.checks = checkRuns("completed", "success");
  await clock.advance(60_000);
  expect(toasts.filter((text) => text?.includes("checks"))).toEqual([
    "#59 checks passing",
  ]);
  expect(clips).toEqual([{ asset: "assets/ready-chime.wav" }]);
  // Passing stays passing: no second toast.
  await clock.advance(60_000);
  expect(toasts.filter((text) => text?.includes("checks"))).toEqual([
    "#59 checks passing",
  ]);
});

test("a run that fails says failing", async ($, on) => {
  const { clock, world, toasts } = polling(on);
  await open($);
  await clock.advance(60_000);
  world.checks = checkRuns("completed", "failure");
  await clock.advance(60_000);
  expect(toasts.filter((text) => text?.includes("checks"))).toEqual([
    "#59 checks failing",
  ]);
});

test("GitHub throttling skips ticks, then reads again", async ($, on) => {
  const { clock, world } = polling(on);
  await open($);
  await clock.advance(60_000);
  expect(world.lists).toBe(1);
  world.isThrottled = true;
  await clock.advance(60_000);
  expect(world.lists).toBe(2);
  await clock.advance(60_000);
  expect(world.lists).toBe(2);
  await clock.advance(60_000);
  expect(world.lists).toBe(3);
});

test("the poll stops when the session ends", async ($, on) => {
  const { clock, world } = polling(on);
  await open($);
  await clock.advance(60_000);
  expect(world.lists).toBe(1);
  await $.session.end({
    reason: "prompt_input_exit",
    sessionId: "s1",
    resume: { id: "s1" },
  } as never);
  await clock.advance(300_000);
  expect(world.lists).toBe(1);
});
