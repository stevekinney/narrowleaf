import { expect, test } from "claude-code/testing";

import { BAND, scriptHost, statusCommand, statusJson } from "./support";

// The band is drawn from what Local last read. Nothing else refreshes it between turns, so a
// server started outside the pane stayed "unavailable" until Details opened.
function scriptedServer(on: Parameters<typeof scriptHost>[0]) {
  const server = { state: "unavailable" as string };
  const host = scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? {
          stdout: statusJson({
            state: server.state,
            ...(server.state === "ready"
              ? { taskId: 1, httpsUrl: "https://main.narrowleaf.localhost" }
              : { reason: "Pueue isn't answering." }),
          }),
        }
      : undefined,
  );
  return { server, ...host };
}

test("the band reads Local again when a turn ends", async ($, on) => {
  const { server, calls, clock } = scriptedServer(on);
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  on("session.state", (_, event) => ({ status: event.status }));
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
  await clock.settle();

  const ui = await $.ui.mount({ ...BAND, surface: "terminal" });
  expect(
    await ui.find({ type: "Text", text: /Local unavailable/ }),
  ).toBeDefined();
  const readsAtStart = calls.filter(
    (call) => call.argv.join(" ") === statusCommand,
  ).length;

  // The dev server comes up outside the pane; the person keeps talking to Claude.
  server.state = "ready";
  await $.session.state({ status: "busy" });
  await clock.settle();
  expect(
    calls.filter((call) => call.argv.join(" ") === statusCommand).length,
  ).toBe(readsAtStart);

  await $.session.state({ status: "idle" });
  await clock.settle();
  expect(await ui.find({ type: "Text", text: /Local ready/ })).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /Local unavailable/ }),
  ).toBeUndefined();
  await ui.unmount();
});

test("a session waiting on the person does not read Local", async ($, on) => {
  const { server, calls, clock } = scriptedServer(on);
  server.state = "stopped";
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  on("session.state", (_, event) => ({ status: event.status }));
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
  await clock.settle();
  const before = calls.length;
  await $.session.state({
    status: "waiting",
    waitingFor: "permission",
  } as never);
  await clock.settle();
  expect(calls.length).toBe(before);
});
