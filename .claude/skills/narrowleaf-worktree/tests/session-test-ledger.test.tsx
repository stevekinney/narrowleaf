import { expect, mock, test } from "claude-code/testing";

import { scriptHost } from "./support";
import {
  ledgerText,
  parseRun,
  printedOutput,
} from "../hooks/session/test-ledger";

const vitest = [
  " Test Files  9 passed (9)",
  "      Tests  144 passed (144)",
  "   Duration  1.01s (transform 120ms, tests 600ms)",
].join("\n");

const playwright = "  1 failed\n  4 passed (3.2s)";

test("each runner's summary becomes the ledger line", () => {
  expect(ledgerText(parseRun(vitest)!)).toBe(
    "Vitest: 144 passed, 0 failed · 1.0 s",
  );
  expect(ledgerText(parseRun(playwright)!)).toBe(
    "Playwright: 4 passed, 1 failed · 3.2 s",
  );
  expect(
    parseRun("\n 123 pass\n 21 fail\nRan 144 tests across 9 files. [850.00ms]"),
  ).toMatchObject({
    runner: "Tests",
    passed: 123,
    failed: 21,
    durationMilliseconds: 850,
  });
  expect(parseRun("\u001b[32m 4 passed\u001b[39m in the log")).toBeNull();
  expect(parseRun("Tests  12 passed")).toBeNull();
});

test("the output is read from the record's streams, else the text", () => {
  expect(printedOutput({ result: { stdout: "a", stderr: "b" } })).toBe("a\nb");
  expect(printedOutput({ result: "x", text: "from text" })).toBe("from text");
});

// These tests run once register.tsx calls registerTestLedger (see the report): the plugin's own
// hooks answer, and the test stands in for the tool and the engine beneath them. A tool-result row
// cannot be raised from a test, so the line that follows it (flushLedger) is checked by reading,
// not by running.
function bashHost(on: Parameters<typeof mock.session>[0], stdout: string) {
  scriptHost(on, () => ({ exitCode: 1, stderr: "none" }));
  on("ui.log", () => ({ value: undefined }));
  on(
    "tool.call",
    () =>
      ({
        result: { stdout, stderr: "", interrupted: false },
        text: stdout,
      }) as never,
  );
}

test("a finished test run passes through untouched", async ($, on) => {
  bashHost(on, vitest);
  const answer = await $.tool.call({
    tool: "Bash",
    command: "pnpm run test",
  } as never);
  // The ledger only watches: the model reads the result exactly as the tool gave it.
  expect(answer).toMatchObject({ result: { stdout: vitest } });
});

test("a Bash call that is not a test run passes through untouched", async ($, on) => {
  bashHost(on, "On branch main");
  const answer = await $.tool.call({
    tool: "Bash",
    command: "git status",
  } as never);
  expect(answer).toMatchObject({ result: { stdout: "On branch main" } });
});
