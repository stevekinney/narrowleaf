---
name: review-issue
description: Use before opening a pull request for a Narrowleaf Linear issue (NL-123), to check with the stickler agent that the finished branch meets the issue's acceptance criteria, decisions and out-of-scope list. Builds the contract from Linear, runs the check, and records the result. Not for a general code review (CI and review bots do that) and not for fast-path issues.
---

# Review an issue against its contract

`deliver-issue` calls this. It can also run on its own when the owner asks whether a branch does what its issue says. The agent is `stickler` (`.claude/agents/stickler.md`): read-only, Opus, high effort. It has no Linear or GitHub tools, so everything it needs goes to it in the prompt and in files.

## Gotchas

- **Skip fast-path issues.** An issue with both the `Fast path` label and the `Fast path:` line has no Stickler step. Say so and stop. Either mark alone means the full path.
- **Check a stable branch.** The branch is committed and pushed, the working tree is clean, and typecheck, lint, format, tests and any Playwright spec pass. Stickler fails the review if `git status` or `HEAD` changes under it, so don't edit while it runs.
- **The diff base is the pull request's base.** `origin/project/<slug>` for a project issue, `origin/main` otherwise. Using `main` for a project issue puts every earlier issue in the diff.
- **Don't soften the verdict.** A departure is a departure, even when the code is better than the issue. If the issue is wrong, that's a **Decision** for the owner, and the issue gets updated.
- **Don't widen the scope.** It isn't a bug hunt. Don't ask it to review quality, and don't act on style notes it makes.
- **One round, one head.** After any new commit, run it again. A verdict belongs to one commit.

## Steps

1. **Confirm the branch is stable.** `git status --porcelain` prints nothing and the branch is pushed. Record `git rev-parse HEAD`.
2. **Build the contract.** Write `tmp/review/NL-<number>-contract.md` with:
   - the issue's full description, from `get_issue`;
   - every comment that records a decision, from `list_comments`, quoted with its author and date;
   - the project's non-goals, when the issue is in a project;
   - the draft pull request description, if there is one.
3. **Run Stickler.** Spawn the `stickler` agent. Give it the path to the contract file, the diff command `git diff <base>...HEAD` with the base from the gotcha above, and the head SHA. Give it nothing about what you think the result is.
4. **Read the result.** It ends with `Conforms to the contract` or `N departures`.
   - **Conforms:** comment **Stickler** on the issue with the head SHA and "Conforms". Return the criteria table for the pull request body.
   - **Departures:** comment **Stickler** with the head SHA and the departures in one line each. Return them to the builder to fix, commit and run again. Anything marked `unverifiable` is either a command to run, or a question for the owner. Don't leave it.
5. **Stop after three rounds** without `Conforms`. Tell the owner which departures remain, and whether they look like a bad fix or a bad issue.
