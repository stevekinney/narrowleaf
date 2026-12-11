import { expect, test } from "claude-code/testing";

import { safeCommandReason } from "../hooks/behaviour/safe-commands";

const allowed = [
  "node scripts/worktree-dev.ts status",
  "node scripts/worktree-dev.ts status --json",
  "node scripts/worktree-dev.ts probe",
  "node scripts/worktree-dev.ts logs",
  "git status",
  "git status --short",
  "git diff main...HEAD -- packages/domain",
  "git log --oneline -n 5",
  "git diff --no-textconv HEAD",
  "git diff --text HEAD",
  "git log --grep='a;b' --format=%h",
  "gh pr view 51",
  "gh pr view 51 --json state",
  "gh pr checks 51",
];

const refused = [
  "node scripts/worktree-dev.ts stop",
  "node scripts/worktree-dev.ts start",
  "node scripts/worktree-dev.ts status --watch",
  "node scripts/worktree-dev.ts logs --follow",
  "git status; rm -rf /",
  "git status && git push",
  "git log | sh",
  "git status `id`",
  "git log $(id)",
  "git diff > out.txt",
  "git diff --output=out.txt",
  "git log --output out.txt",
  "git diff --ext-diff",
  "git diff --textconv",
  "git log -p --textconv",
  "git diff --textc HEAD",
  "git log --outp=x",
  "git diff -O orders",
  "git -c core.pager=sh log",
  "git commit -m x",
  "git push",
  "git status\nrm x",
  "FOO=1 git status",
  "gh pr view 51 --web",
  "gh pr merge 51",
  "gh pr create",
  "git log 'a$(id)'",
  "git log ~/x",
  "",
];

for (const command of allowed) {
  test(`allows ${JSON.stringify(command)}`, () => {
    expect(safeCommandReason(command)).not.toBeNull();
  });
}

for (const command of refused) {
  test(`does not allow ${JSON.stringify(command)}`, () => {
    expect(safeCommandReason(command)).toBeNull();
  });
}

test("an ask becomes an allow for a listed command, and nothing else changes", async ($, on) => {
  on("tool.check", (_, event) => ({
    decision: event.tool === "Read" ? "allow" : "ask",
  }));
  const safe = await $.tool.check({
    tool: "Bash",
    input: { command: "git status" },
  });
  expect(safe.decision).toBe("allow");
  const other = await $.tool.check({
    tool: "Bash",
    input: { command: "git push" },
  });
  expect(other.decision).toBe("ask");
});

test("a deny the core already reached stands", async ($, on) => {
  on("tool.check", () => ({ decision: "deny", reason: "denied by a rule" }));
  const decided = await $.tool.check({
    tool: "Bash",
    input: { command: "git log" },
  });
  expect(decided.decision).toBe("deny");
});
