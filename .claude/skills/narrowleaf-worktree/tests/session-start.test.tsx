import { expect, test } from "claude-code/testing";

import { BAND, scriptHost, statusCommand, statusJson } from "./support";

test("starting a session reads the checkout and the dev server, and the band shows them", async ($, on) => {
  const { calls, clock } = scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? { stdout: statusJson({ state: "stopped" }) }
      : undefined,
  );
  on("command.register", () => ({ value: { command: "narrowleaf" } }));
  on("session.start", (_, event) => ({ cwd: event.cwd }));
  await $.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
  await clock.settle();

  const ui = await $.ui.mount({ ...BAND, surface: "terminal" });
  // The branch names NL-84, which is shown unverified until Linear is asked from the pane.
  expect(
    await ui.find({ type: "Text", text: "NL-84? · Local stopped" }),
  ).toBeDefined();
  // Local only: no provider call before the person opens Details.
  expect(
    calls.map((call) => call.argv[0]).filter((program) => program === "gh"),
  ).toEqual([]);
  await ui.unmount();
});
