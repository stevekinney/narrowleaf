// Refuses the four shell commands CLAUDE.md forbids, quoting the rule back to the model so it
// changes course instead of retrying. The command is read as shell (library/shell-command.ts), so
// `echo "--no-verify"` or a heredoc that mentions a rule is let through, while a quoted flag such as
// `pkill "-f" vite` is still a flag, because the shell strips the quotes.
import type { PluginOptions, Register } from "claude-code";

import {
  argumentsOf,
  flagsOf,
  programOf,
  shellCommands,
} from "../../library/shell-command";
import type { Word } from "../../library/shell-command";

type Rule = {
  /** What CLAUDE.md says, word for word. */
  quote: string;
  /** What to do instead. */
  instead: string;
  matches: (words: Word[]) => boolean;
};

/** A short flag cluster such as `-fu` that contains `letter` before any letter taking a value. */
function hasShortFlag(
  flags: readonly string[],
  letter: string,
  valueLetters = "",
): boolean {
  return flags.some((flag) => {
    if (!/^-[a-zA-Z]+$/.test(flag)) return false;
    for (const character of flag.slice(1)) {
      if (character === letter) return true;
      if (valueLetters.includes(character)) return false;
    }
    return false;
  });
}

/** The git subcommand and what follows it, past global options such as `-C dir`. */
function gitCommand(
  words: Word[],
): { subcommand: string; rest: Word[] } | null {
  if (programOf(words) !== "git") return null;
  const takesValue = new Set(["-C", "-c", "--git-dir", "--work-tree"]);
  let index = 1;
  while (index < words.length) {
    const word = words[index];
    if (word === undefined) return null;
    if (!word.text.startsWith("-")) {
      return { subcommand: word.text, rest: words.slice(index) };
    }
    index += takesValue.has(word.text) ? 2 : 1;
  }
  return null;
}

function killsDevelopmentServer(words: Word[]): boolean {
  if (programOf(words) !== "pkill") return false;
  const flags = flagsOf(words);
  const isFull = hasShortFlag(flags, "f") || flags.includes("--full");
  return (
    isFull &&
    argumentsOf(words).some((word) => /vite|react-router/i.test(word.text))
  );
}

function skipsHooks(words: Word[]): boolean {
  const git = gitCommand(words);
  if (git === null) return false;
  const flags = flagsOf(git.rest);
  if (flags.includes("--no-verify")) return true;
  // `git commit -n` is the short form; `-m` takes a value, so a flag after it is not a cluster.
  return git.subcommand === "commit" && hasShortFlag(flags, "n", "mFcCS");
}

function mergesPullRequest(words: Word[]): boolean {
  if (programOf(words) !== "gh") return false;
  const rest = argumentsOf(words).map((word) => word.text);
  const pr = rest.indexOf("pr");
  return pr !== -1 && rest[pr + 1] === "merge";
}

function forcePushes(words: Word[]): boolean {
  const git = gitCommand(words);
  if (git === null || git.subcommand !== "push") return false;
  const flags = flagsOf(git.rest);
  const isForced =
    hasShortFlag(flags, "f", "o") ||
    flags.some(
      (flag) =>
        flag === "--force" ||
        flag.startsWith("--force-with-lease") ||
        flag === "--force-if-includes",
    );
  // `git push origin +main` forces that ref without any flag.
  const hasForcedRef = argumentsOf(git.rest).some((word) =>
    word.text.startsWith("+"),
  );
  return isForced || hasForcedRef;
}

/** A refspec's destination: `main` in `main`, `HEAD:main`, `+topic:refs/heads/main` or `:main`. */
function destinationOf(refspec: string): string {
  const withoutForce = refspec.replace(/^\+/, "");
  const colon = withoutForce.lastIndexOf(":");
  return colon === -1 ? withoutForce : withoutForce.slice(colon + 1);
}

/** `git push <remote> <refspec>…` whose refspec lands on `main`, or `--all`/`--mirror`, which can. */
function pushesToMain(words: Word[]): boolean {
  const git = gitCommand(words);
  if (git === null || git.subcommand !== "push") return false;
  const flags = flagsOf(git.rest);
  if (flags.includes("--mirror") || flags.includes("--all")) return true;
  // The first operand is the remote; the rest are refspecs.
  const refspecs = argumentsOf(git.rest).slice(1);
  return refspecs.some((word) =>
    ["main", "refs/heads/main"].includes(destinationOf(word.text)),
  );
}

const pushesToMainOrForces = (words: Word[]): boolean =>
  pushesToMain(words) || forcePushes(words);

export const rules: readonly Rule[] = [
  {
    quote:
      'Never `pkill -f vite` or `pkill -f "react-router dev"`: stop only the processes you started.',
    instead:
      "Stop this checkout's server with `node scripts/worktree-dev.ts stop`.",
    matches: killsDevelopmentServer,
  },
  {
    quote: "Never skip it with `--no-verify`; fix what it reports.",
    instead: "Read what Lefthook printed, fix it, and commit again.",
    matches: skipsHooks,
  },
  {
    quote: "Only the owner merges into `main`.",
    instead:
      "Into a `project/**` branch, run `pnpm run merge-into-project-branch <number>`; otherwise leave the pull request for the owner.",
    matches: mergesPullRequest,
  },
  {
    quote: "Never push to `main` or force-push a project branch.",
    instead:
      "Push your own branch and open a pull request into `main`; if a push is rejected, merge first instead of forcing.",
    matches: pushesToMainOrForces,
  },
];

/** The refusal for the first rule the command breaks, or null when it is fine. */
export function refusalFor(command: string): string | null {
  const commands = shellCommands(command);
  for (const rule of rules) {
    if (commands.some((words) => rule.matches(words))) {
      return `narrowleaf-worktree refused this command. CLAUDE.md: "${rule.quote}" ${rule.instead}`;
    }
  }
  return null;
}

export function registerGuardCommands(
  on: Parameters<Register>[0],
  _options: PluginOptions,
): void {
  // A guard that throws must not block every shell command: the catch fails open to the engine's
  // own permission rules, which still apply.
  on("tool.call", { tool: "Bash" }, ($, e, next) => {
    const refusal = refusalFor(e.command);
    return refusal === null ? next(e) : { deny: refusal };
  }).catch(($, e, next) => next(e));
}
