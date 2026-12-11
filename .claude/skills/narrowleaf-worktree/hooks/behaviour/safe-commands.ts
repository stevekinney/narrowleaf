// Allows a short list of read-only commands without a prompt, when they are the whole command.
// The line is read as shell words: any operator outside quotes (`;`, `&&`, `|`, a redirection, a
// substitution, a glob) sends the command back to the normal check. A deny the core already
// reached is never overturned; only an `ask` is upgraded.
import type { PluginOptions, Register } from "claude-code";

import { isWritingOption } from "../../library/git-options";

type On = Parameters<Register>[0];

const unquotedForbidden = /[;&|<>()`{}$\\\n\r*?[\]!]/;
const quotedForbidden = /[$`\\\n\r]/;

/** The words of a simple command, or null when it holds anything but plain words. */
export function simpleWords(command: string): string[] | null {
  const words: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let isOpen = false;
  if (/[\n\r]/.test(command.trim())) return null;
  for (const character of command.trim()) {
    if (quote !== null) {
      if (character === quote) quote = null;
      else if (quotedForbidden.test(character)) return null;
      else current += character;
    } else if (character === "'" || character === '"') {
      quote = character;
      isOpen = true;
    } else if (/\s/.test(character)) {
      if (isOpen) words.push(current);
      current = "";
      isOpen = false;
    } else if (unquotedForbidden.test(character)) {
      return null;
    } else {
      if (
        (current === "" && character === "~") ||
        (current === "" && character === "#")
      ) {
        return null;
      }
      current += character;
      isOpen = true;
    }
  }
  if (quote !== null) return null;
  if (isOpen) words.push(current);
  return words;
}

const gitForbidden = [
  /^--output/,
  /^--ext-diff$/,
  /^--no-index$/,
  /^--open-files-in-pager/,
  /^-[A-Za-z]*O/,
];

function isSafeGit(words: string[]): boolean {
  const [, subcommand, ...rest] = words;
  if (!["status", "diff", "log"].includes(subcommand ?? "")) return false;
  // A text converter or external diff that the person's own git configuration turns on still runs
  // by default, as it would for any `git diff` they approve; only asking for one by option is refused.
  return !rest.some(
    (word) =>
      isWritingOption(word) ||
      gitForbidden.some((pattern) => pattern.test(word)),
  );
}

function isSafeGithub(words: string[]): boolean {
  const [, group, action, ...rest] = words;
  if (group !== "pr" || !["view", "checks"].includes(action ?? ""))
    return false;
  return !rest.some((word) => word === "-w" || word === "--web");
}

function isSafeWorktreeScript(words: string[]): boolean {
  const [, script, action, ...rest] = words;
  if (script !== "scripts/worktree-dev.ts") return false;
  if (action === "status") {
    return rest.length === 0 || (rest.length === 1 && rest[0] === "--json");
  }
  return (action === "probe" || action === "logs") && rest.length === 0;
}

/** Why the command may run unprompted, or null when it is not on the list. */
export function safeCommandReason(command: string): string | null {
  const words = simpleWords(command);
  if (words === null || words.length === 0) return null;
  const program = words[0];
  if (program === "git" && isSafeGit(words)) return "a read-only git command";
  if (program === "gh" && isSafeGithub(words)) return "a read-only gh command";
  if (program === "node" && isSafeWorktreeScript(words)) {
    return "a read-only worktree-dev command";
  }
  return null;
}

export function registerSafeCommands(on: On, _options: PluginOptions): void {
  on("tool.check", { tool: "Bash" }, async (_$, event, next) => {
    const decided = await next(event);
    if (decided.decision !== "ask") return decided;
    const input = event.input as { command?: unknown } | null;
    const command = typeof input?.command === "string" ? input.command : "";
    const reason = safeCommandReason(command);
    if (reason === null || event.ceiling !== undefined) return decided;
    return { decision: "allow", reason: `narrowleaf-worktree: ${reason}` };
  });
}
