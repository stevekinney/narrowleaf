# 0043. The worktree plugin enforces the repository's rules and extends what Claude can do, inside the session

- Date: 2026-12-11
- Status: Proposed

## Choice

The `narrowleaf-worktree` plugin (`.claude/skills/narrowleaf-worktree`) goes beyond reading state and offering Local-tab controls ([0041](0041-name-local-addresses-from-the-branch.md)). In every Claude Code session in this repository it also:

- **Refuses** Bash commands that CLAUDE.md forbids (`pkill -f vite` and the React Router dev server, `--no-verify`, `gh pr merge`, force-pushes), quoting the rule and the alternative. The rules live in `hooks/conversation/guard-commands.ts`, each with the CLAUDE.md sentence it enforces.
- **Allows** a short, exact list of read-only commands without a permission prompt (`worktree-dev.ts status|probe|logs`, `git status|diff|log`, `gh pr view|checks`). It only turns an "ask" into an "allow", never overrides a deny or a managed ceiling, and rejects compound commands.
- **Gives Claude tools and context**: `worktree_status`, `worktree_start` and `worktree_stop` (through the same checkout-scoped CLI as the pane), the selected issue's acceptance criteria as a system-prompt section marked as quoted data, `@NL-123` attachments, and a read-only `acceptance-checker` agent type.
- **Creates isolated agents' worktrees with Worktrunk** (`vcs.isolate`), so `wt`'s hooks run the bootstrap and stop the dev server on removal. It falls back to the engine's own worktree on any failure and never passes `--yes`.
- **Draws and observes**: the band, the Details pane, cards under tool rows, a status line, toasts, a session theme, and a once-a-minute read of pull request checks.

Anything that stops a process on exit is opt-in (`stopServerOnExit`, default off).

## Why

A rule in CLAUDE.md is a request: the model reads it and decides. Several worktrees share this machine, so one skipped rule (a broad `pkill`) costs other sessions their servers. A hook that refuses the command, and says why, makes the rule hold. The same session already loads the plugin, so the tools Claude needs to check and control this checkout belong there too, behind the same ownership checks the pane uses.

Turned down:

- **Settings hooks (`.claude/settings.json`)**: they can deny, but cannot keep state, draw, or give Claude tools, and they would split the worktree tooling across two mechanisms.
- **Leaving the rules in prose only**: the reason for this record.
- **A separate plugin per feature**: the features share state (Local, Linear) and one `session.start`; splitting them would duplicate the sources.

## Costs

- The plugin runs as the person: `wrangler`, `gh`, `wt` and the worktree CLI, and it can create and remove worktrees. Reading it is part of reviewing it.
- A guard that throws is skipped, so the command goes on. The guard has no denying catch yet.
- Some behaviour is verified only in the plugin test kit, which never raises some events (`state.set`, tool-result `session.append`). The status line, the ready toast and the transcript test rows still need a look in a live session. The Worktrunk path has run only against scripted `wt` output.
- `session.end` shares a 1.5-second budget, so stopping a server on exit may be cut off.
- The engine's plugin interface is early access and changes between releases.

## Where it applies

`.claude/skills/narrowleaf-worktree/`, every Claude Code session in this repository, and any change to the CLAUDE.md rules the guard quotes. When a guarded CLAUDE.md sentence changes, change the matching rule's `quote` in the same change.

## Reopen when

The guard refuses a command a person meant to run and had to work around it, an auto-allowed command turns out to write, a Worktrunk-created agent worktree is left behind or loses its dev server, or a Claude Code release changes the hook interface enough that `claude plugin validate` fails.
