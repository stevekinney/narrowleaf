import { expect, test } from "claude-code/testing";

import { issue84, mcpAnswer } from "./linear-fixtures";
import { scriptHost, statusCommand, statusJson } from "./support";

const status = "mcp__narrowleaf-worktree__worktree_status";
const start = "mcp__narrowleaf-worktree__worktree_start";
const stop = "mcp__narrowleaf-worktree__worktree_stop";
const startCommand = "node scripts/worktree-dev.ts start";
const stopCommand = "node scripts/worktree-dev.ts stop";

test("status reads the server and the selected issue and starts nothing", async ($, on) => {
  const { calls } = scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? {
          stdout: statusJson({
            state: "ready",
            httpsUrl: "https://nl-84-local-tab.narrowleaf.localhost",
          }),
        }
      : undefined,
  );
  on("mcp.call", () => mcpAnswer(issue84));

  const result = await $.tool.call({ tool: status });
  const text = result.text ?? "";
  expect(text).toContain("Dev server: ready");
  expect(text).toContain("https://nl-84-local-tab.narrowleaf.localhost");
  expect(text).toContain("NL-84");
  expect(text).toContain(
    "- [ ] The pane shows Starting only for an owned running task.",
  );
  const lines = calls.map((call) => call.argv.join(" "));
  expect(lines).not.toContain(startCommand);
  expect(lines).not.toContain(stopCommand);
});

test("start runs this checkout's CLI and returns what it printed", async ($, on) => {
  const { calls } = scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand)
      return { stdout: statusJson({ state: "stopped" }) };
    if (line === startCommand)
      return { stdout: "Started on https://x.narrowleaf.localhost\n" };
    return undefined;
  });

  const result = await $.tool.call({ tool: start });
  expect(result.text).toContain("start succeeded");
  expect(result.text).toContain("Started on https://x.narrowleaf.localhost");
  const started = calls.filter((call) => call.argv.join(" ") === startCommand);
  expect(started).toHaveLength(1);
  expect(started[0]?.cwd).toBe("/work/narrowleaf");
});

test("start is refused, and the CLI never asked, when the server already runs", async ($, on) => {
  const { calls } = scriptHost(on, (argv) =>
    argv.join(" ") === statusCommand
      ? { stdout: statusJson({ state: "ready" }) }
      : undefined,
  );

  const result = await $.tool.call({ tool: start });
  expect(result.text).toContain("start did not succeed");
  expect(result.text).toContain("Not run");
  expect(calls.map((call) => call.argv.join(" "))).not.toContain(startCommand);
});

test("a failing stop is reported as a failure with the CLI's words", async ($, on) => {
  scriptHost(on, (argv) => {
    const line = argv.join(" ");
    if (line === statusCommand)
      return { stdout: statusJson({ state: "ready", taskId: 7 }) };
    if (line === stopCommand)
      return { exitCode: 1, stderr: "port still held\n" };
    return undefined;
  });

  const result = await $.tool.call({ tool: stop });
  expect(result.text).toContain("stop did not succeed");
  expect(result.text).toContain("port still held");
});
