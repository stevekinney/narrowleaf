import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";

import {
  parseTestCounts,
  recordsFor,
  registerToolCards,
  runsTests,
} from "../hooks/conversation/tool-cards";

function toolUse(tool: string, input: unknown, output?: unknown, extra = {}) {
  return {
    plugin: "narrowleaf-worktree",
    component: "ToolUse",
    surface: "terminal",
    requestId: "toolu_1",
    props: {
      tool_use_id: "toolu_1",
      tool,
      input,
      isRunning: output === undefined,
      isErrored: false,
      isInterrupted: false,
      output,
      ...extra,
    },
  } as const;
}

// The first hook registered is nearest the caller: the cards go first, and a stand-in for the
// engine's own row goes under them.
function drawRows(on: On): void {
  registerToolCards(on, {});
  on("ui.render", ($, event) => {
    const { Text } = $.ui.resolve(event);
    return <Text>row</Text>;
  });
}

test("test output is counted from vitest, playwright and the plugin runner", () => {
  expect(
    parseTestCounts(
      "Test Files  2 failed | 1 passed (3)\n      Tests  3 failed | 40 passed | 2 skipped (45)",
    ),
  ).toEqual({ passed: 40, failed: 3, skipped: 2 });
  expect(parseTestCounts("  1 failed\n  1 flaky\n  5 passed (3.2s)")).toEqual({
    passed: 5,
    failed: 1,
    skipped: 0,
  });
  expect(parseTestCounts("\n 123 pass\n 21 fail\nRan 144 tests")).toEqual({
    passed: 123,
    failed: 21,
    skipped: 0,
  });
  expect(parseTestCounts("\u001b[32m12 passed\u001b[39m")).toEqual({
    passed: 12,
    failed: 0,
    skipped: 0,
  });
  expect(parseTestCounts("nothing to see")).toBeNull();
});

test("the repository's test commands are recognised and the others are not", () => {
  for (const command of [
    "pnpm run test",
    "corepack pnpm run test:end-to-end",
    "pnpm exec vitest run",
    "cd x && playwright test --project=chromium",
    "claude plugin test /path/to/mod",
  ]) {
    expect(runsTests(command)).toBe(true);
  }
  for (const command of ["pnpm run lint", 'echo "vitest"', "git status"]) {
    expect(runsTests(command)).toBe(false);
  }
});

test("a file's area names the records that govern it", () => {
  const numbers = (path: string) => recordsFor(path).map((r) => r.number);
  expect(numbers("/r/applications/web/application/routes/inbox.tsx")).toEqual([
    "0002",
    "0004",
  ]);
  expect(numbers("/r/applications/web/library/middleware/session.ts")).toEqual([
    "0002",
    "0004",
  ]);
  expect(numbers("/r/applications/web/vite.config.ts")).toEqual(["0002"]);
  expect(numbers("/r/packages/storage/library/migrations.ts")).toEqual([
    "0006",
    "0017",
  ]);
  expect(numbers("/r/packages/components/library/button.tsx")).toEqual([
    "0003",
  ]);
  expect(numbers("/r/scripts/worktree-dev.ts")).toEqual(["0041"]);
  expect(numbers("/r/packages/storage/tests/store.test.ts")).toEqual([
    "0006",
    "0017",
    "0022",
  ]);
  expect(numbers("/r/documentation/notes.md")).toEqual([]);
});

test("a passing test run gets a card with its counts", async ($, on) => {
  drawRows(on);
  const ui = await $.ui.mount(
    toolUse(
      "Bash",
      { command: "pnpm run test" },
      { stdout: "      Tests  40 passed | 2 skipped (42)", stderr: "" },
    ) as never,
  );
  expect(
    await ui.find({ type: "Text", text: "✓ 40 passed · 2 skipped" }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: "row" })).toBeDefined();
  await ui.unmount();
});

test("a failing run says failed, and a run still going or another command gets no card", async ($, on) => {
  drawRows(on);
  const failed = await $.ui.mount(
    toolUse(
      "Bash",
      { command: "claude plugin test ." },
      { stdout: " 123 pass\n 21 fail", stderr: "" },
      { isErrored: true },
    ) as never,
  );
  expect(
    await failed.find({ type: "Text", text: "✗ 123 passed · 21 failed" }),
  ).toBeDefined();
  await failed.unmount();

  const running = await $.ui.mount(
    toolUse("Bash", { command: "pnpm run test" }) as never,
  );
  expect(await running.find({ type: "Text", text: /passed/ })).toBeUndefined();
  await running.unmount();

  const other = await $.ui.mount(
    toolUse(
      "Bash",
      { command: "ls" },
      { stdout: "5 passed", stderr: "" },
    ) as never,
  );
  expect(await other.find({ type: "Text", text: /passed/ })).toBeUndefined();
  await other.unmount();
});

test("an Edit of a route shows the records for routes", async ($, on) => {
  drawRows(on);
  const ui = await $.ui.mount(
    toolUse(
      "Edit",
      { file_path: "/r/applications/web/application/routes/inbox.tsx" },
      { ok: true },
    ) as never,
  );
  expect(
    await ui.find({ type: "Text", text: /^Decision 0002 · React 19/ }),
  ).toBeDefined();
  expect(
    await ui.find({ type: "Text", text: /^Decision 0004 · One SQLite/ }),
  ).toBeDefined();
  await ui.unmount();
});
