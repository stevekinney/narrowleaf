import { expect, test } from "claude-code/testing";

import {
  agentName,
  isReadOnlyCommand,
} from "../hooks/claude/acceptance-checker";
import { scriptHost } from "./support";

const checker = "narrowleaf-worktree:acceptance-checker";

test("only read-only git commands pass the guard", () => {
  for (const command of [
    "git diff main...HEAD",
    "git diff --stat origin/main...HEAD -- applications/web",
    "git merge-base HEAD origin/main",
    "git log --oneline -5",
    "git show HEAD:package.json",
    "git status --short",
    "git log -p --no-ext-diff -3",
    "git diff --text HEAD~1",
    "git branch --show-current",
  ]) {
    expect(isReadOnlyCommand(command)).toBe(true);
  }
  for (const command of [
    "git push origin main",
    "git checkout main",
    "git diff; rm -rf .",
    "git diff | sh",
    "git diff $(whoami)",
    "git log > out.txt",
    "rm -rf node_modules",
    "pnpm test",
    "git branch -D main",
    "git diff --output=CLAUDE.md HEAD~1",
    "git diff --output CLAUDE.md",
    'git diff "--output=CLAUDE.md"',
    "git log -p --outp=package.json",
    "git show --ext-diff HEAD",
    "git diff --textconv HEAD",
    "git branch --show-current --no-show-current -D victim",
    "git branch --show-current -D victim",
  ]) {
    expect(isReadOnlyCommand(command)).toBe(false);
  }
});

function guardHost(on: Parameters<typeof scriptHost>[0]) {
  scriptHost(on, () => undefined);
  on("agent.list", () => ({
    value: [
      {
        id: "checker-1",
        type: checker,
        description: "check",
        status: "running",
      },
      {
        id: "other-1",
        type: "Explore",
        description: "look",
        status: "running",
      },
    ],
  }));
  on("tool.call", { tool: "Bash" }, () => ({ result: { stdout: "ran" } }));
}

test("the checker may run git diff and nothing else", async ($, on) => {
  guardHost(on);

  const allowed = await $.tool.call({
    tool: "Bash",
    command: "git diff origin/main...HEAD --stat",
    agentId: "checker-1",
  });
  expect(allowed.deny).toBeUndefined();

  const refused = await $.tool.call({
    tool: "Bash",
    command: "git push origin HEAD",
    agentId: "checker-1",
  });
  expect(refused.text ?? refused.deny).toContain(
    `${agentName} may run only read-only git commands`,
  );
});

test("other agents and the main conversation are not restricted by it", async ($, on) => {
  guardHost(on);

  for (const agentId of ["other-1", undefined]) {
    const result = await $.tool.call({
      tool: "Bash",
      command: "pnpm run typecheck",
      ...(agentId === undefined ? {} : { agentId }),
    });
    expect(result.deny).toBeUndefined();
    expect(result.isError).toBeUndefined();
  }
});
