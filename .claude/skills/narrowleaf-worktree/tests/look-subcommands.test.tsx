import { expect, test } from "claude-code/testing";

import { issue84, mcpAnswer } from "./linear-fixtures";
import { scriptHost, statusCommand, statusJson } from "./support";

/** Runs `/narrowleaf <args>` through the mod's own command.run hook, as the person would. */
async function run($: Parameters<Parameters<typeof test>[1]>[0], args: string) {
  const result = await $.command.run({ command: "narrowleaf", args });
  return result.text;
}

const startCommand = "node scripts/worktree-dev.ts start";

test("no arguments and open leave the pane to the command", async ($, on) => {
  const { clock } = scriptHost(on, () => undefined);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  // Both open the pane, which a terminal test can see as the command's own answer.
  expect(await run($, "")).toBe("Details opened.");
  expect(await run($, "  Open ")).toBe("Details opened.");
  // Opening starts reads in the background; let them finish inside the test.
  await clock.settle();
});

test("status reads Local again and prints it", async ($, on) => {
  scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? { stdout: statusJson({ state: "stopped" }) }
      : undefined,
  );
  const answer = await run($, "status");
  expect(answer).toContain("State: Stopped");
});

test("start asks the CLI once and prints what it said", async ($, on) => {
  let state = "stopped";
  const { calls } = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === startCommand) {
      state = "starting";
      return { stdout: "queued task 9\n" };
    }
    return line === statusCommand
      ? { stdout: statusJson({ state, taskId: 9 }) }
      : undefined;
  });
  const answer = await run($, "start");
  expect(answer).toContain("queued task 9");
  expect(calls.filter((call) => call.argv[2] === "start")).toHaveLength(1);
});

test("issue selects a normalized identifier and refuses nonsense", async ($, on) => {
  scriptHost(on, () => undefined);
  const asked: string[] = [];
  on("mcp.call", (_, event) => {
    asked.push(String(event.args["id"]));
    return mcpAnswer(issue84);
  });
  const answer = await run($, "issue nl-84");
  expect(asked[0]).toBe("NL-84");
  expect(answer).toContain("NL-84");
  expect(answer).toContain("Connect the Local pane");
  const before = asked.length;
  const bad = await run($, "issue banana");
  expect(bad).toContain("not an issue identifier");
  expect(asked).toHaveLength(before);
});

test("an unknown subcommand prints the usage", async ($, on) => {
  scriptHost(on, () => undefined);
  const answer = await run($, "dance");
  expect(answer).toContain("Unknown subcommand");
  expect(answer).toContain("Usage: /narrowleaf");
});

test("subcommand names complete after /narrowleaf and nowhere else", async ($, on) => {
  on("prompt.autocomplete", { token: /./ }, () => ({ suggestions: [] }));
  const after = await $.prompt.autocomplete({
    text: "/narrowleaf st",
    cursor: 14,
    token: "st",
    start: 12,
  });
  expect(after.suggestions.map((row) => row.text)).toEqual([
    "start",
    "stop",
    "status",
  ]);
  const elsewhere = await $.prompt.autocomplete({
    text: "hello st",
    cursor: 8,
    token: "st",
    start: 6,
  });
  expect(elsewhere.suggestions).toEqual([]);
});
