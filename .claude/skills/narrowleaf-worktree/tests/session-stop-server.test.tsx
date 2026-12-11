import { expect, test, type TestBody } from "claude-code/testing";

import { isLeaving, wantsStop } from "../hooks/session/stop-server";
import { scriptHost, statusCommand, statusJson } from "./support";

test("only leaving counts, and only when the option is on", () => {
  expect(isLeaving("prompt_input_exit")).toBe(true);
  expect(isLeaving("logout")).toBe(true);
  for (const reason of ["clear", "resume", "other", "unload"]) {
    expect(isLeaving(reason)).toBe(false);
  }
  expect(wantsStop({})).toBe(false);
  expect(wantsStop({ stopServerOnExit: false })).toBe(false);
  expect(wantsStop({ stopServerOnExit: true })).toBe(true);
});

const stopCommand = "node scripts/worktree-dev.ts stop";

// These tests need registerStopServer wired in register.tsx and the manifest's `stopServerOnExit`.
function runningServer(on: Parameters<typeof scriptHost>[0]) {
  let state = "ready";
  const host = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand) {
      return {
        stdout: statusJson(
          state === "ready"
            ? { state, taskId: 4, httpsUrl: "https://x.narrowleaf.localhost" }
            : { state },
        ),
      };
    }
    if (line === stopCommand) {
      state = "stopped";
      return { stdout: "stopped\n" };
    }
    return undefined;
  });
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  on("session.end", (_, event) => ({ sessionId: event.sessionId }));
  on("ui.log", () => ({ value: undefined }));
  return host;
}

async function leave(
  $: Parameters<TestBody>[0],
  reason: string,
  clock: { settle: () => Promise<void> },
) {
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
  await clock.settle();
  await $.session.end({
    reason,
    sessionId: "s1",
    resume: { id: "s1" },
  } as never);
}

const stops = (calls: readonly { argv: readonly string[] }[]) =>
  calls.filter((call) => call.argv.join(" ") === stopCommand).length;

test(
  "leaving with the option on stops a server Pueue owns",
  { options: { stopServerOnExit: true } },
  async ($, on) => {
    const { calls, clock } = runningServer(on);
    await leave($, "prompt_input_exit", clock);
    expect(stops(calls)).toBe(1);
  },
);

test(
  "a /clear does not stop it",
  { options: { stopServerOnExit: true } },
  async ($, on) => {
    const { calls, clock } = runningServer(on);
    await leave($, "clear", clock);
    expect(stops(calls)).toBe(0);
  },
);

test("the default leaves the server running", async ($, on) => {
  const { calls, clock } = runningServer(on);
  await leave($, "prompt_input_exit", clock);
  expect(stops(calls)).toBe(0);
});
