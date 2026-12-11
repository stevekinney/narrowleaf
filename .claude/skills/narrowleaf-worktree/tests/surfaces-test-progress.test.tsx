import { expect, test } from "claude-code/testing";

import { scriptHost } from "./support";
import {
  createRunTracker,
  parseProgress,
  progressLine,
  runnerOf,
} from "../hooks/surfaces/test-progress";

test("test runners are recognised and other commands are not", () => {
  expect(runnerOf("pnpm exec vitest run")).toBe("Vitest");
  expect(runnerOf("corepack pnpm run test")).toBe("Vitest");
  expect(runnerOf("cd x && playwright test --project=a")).toBe("Playwright");
  expect(runnerOf("pnpm run test:end-to-end")).toBe("Playwright");
  expect(runnerOf("claude plugin test .")).toBe("Plugin tests");
  expect(runnerOf("pnpm run lint")).toBeNull();
  expect(runnerOf("git status")).toBeNull();
});

test("counts come from each runner's output, partial or whole", () => {
  expect(parseProgress("      Tests  1 failed | 11 passed (12)")).toEqual({
    passed: 11,
    failed: 1,
    total: 12,
  });
  expect(parseProgress("  5 passed (3.2s)")).toEqual({
    passed: 5,
    failed: 0,
    total: null,
  });
  expect(parseProgress("\n 123 pass\n 21 fail\n")).toEqual({
    passed: 123,
    failed: 21,
    total: null,
  });
  expect(parseProgress("  ✓  1 [a] › x\n  ✘  2 [a] › y\n[3/40] › z")).toEqual({
    passed: 1,
    failed: 1,
    total: 40,
  });
  expect(parseProgress("starting up")).toBeNull();
});

test("the line says the runner, the seconds and the counts when there are some", () => {
  expect(progressLine("Vitest", null, 4)).toBe("Vitest running · 4s");
  expect(progressLine("Vitest", { passed: 3, failed: 1, total: 12 }, 9)).toBe(
    "Vitest running · 9s · 3 passed · 1 failed · of 12",
  );
});

test("the tracker keeps a bounded tail per call and forgets a finished one", () => {
  const tracker = createRunTracker();
  tracker.start("a", "Vitest", 0);
  tracker.notePiece("a", "x".repeat(30000));
  expect(tracker.get("a")?.text.length).toBe(20000);
  tracker.notePiece("missing", "ignored");
  tracker.finish("a");
  expect(tracker.get("a")).toBeUndefined();
});

// This mounts the mod's own hooks module: registerTestProgress must be wired in register.tsx.
test("a running test command's pill names the runner; another command's is the engine's", async ($, on) => {
  const { clock } = scriptHost(on, () => undefined);
  const hints: string[] = [];
  on("tool.call", () => new Promise(() => undefined));
  on("ui.render", (_, event) => {
    hints.push((event.props as { hint: string }).hint);
    return { type: "Text", props: {}, children: [] } as never;
  });
  void $.tool.call({
    tool: "Bash",
    command: "pnpm exec vitest run",
    tool_use_id: "t1",
  } as never);
  await clock.settle();
  const ui = await $.ui.mount({
    plugin: "narrowleaf-worktree",
    surface: "terminal",
    component: "ToolProgress",
    requestId: "t1",
    props: {
      tool_use_id: "t1",
      kind: "background_hint",
      hint: "(ctrl+b to run in background)",
    },
  } as never);
  expect(hints[0]).toMatch(/^Vitest running · \d+s \(ctrl\+b/);
  await ui.unmount();
  const other = await $.ui.mount({
    plugin: "narrowleaf-worktree",
    surface: "terminal",
    component: "ToolProgress",
    requestId: "t2",
    props: { tool_use_id: "t2", kind: "background_hint", hint: "plain" },
  } as never);
  expect(hints[1]).toBe("plain");
  await other.unmount();
});
