# Delivery workflow

How a Ready issue becomes merged code, and what gets written down on the way. The decision is [0040](decisions/0040-agents-merge-into-project-branches-and-the-owner-merges-main.md). Four skills in `.agents/skills/` (linked from `.claude/skills/`) run it: `deliver-issue`, `deliver-project`, `review-issue` and `retrospective`. The `stickler` agent does the check.

```text
No project   Ready → build on nl-N-slug → Stickler → PR to main ──────────────→ owner merges → Done
Project      Ready → build on nl-N-slug → Stickler → PR to project/<slug> → agent merges → Done
             … every issue …  →  one PR, project/<slug> to main  →  owner merges  →  retrospective if warranted
Fast path    the same lines, with no Stickler step
```

## Which base branch

| Issue              | Branch off              | Pull request to       | Merged by | Linear keyword in the PR          |
| ------------------ | ----------------------- | --------------------- | --------- | --------------------------------- |
| In no project      | `origin/main`           | `main`                | Owner     | `Closes NL-N`                     |
| In a project       | `origin/project/<slug>` | `project/<slug>`      | Agent     | `Part of NL-N`                    |
| The project itself | `origin/main`           | `main` (merge commit) | Owner     | None: its issues are already Done |

`<slug>` is the project name in kebab-case without the `Narrowleaf ` prefix. `Part of` links the pull request without moving the issue. The agent sets Done itself when the merge lands.

## Linear work log

Issue comments hold milestones and hurdles, so someone who opens the issue later can see what happened without reading a session. One comment per event, three lines at most, starting with the event in bold. Never comment on a commit, a test run or a passing check.

| Event         | When                                                                                       | Holds                                                            |
| ------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **Started**   | Work begins and the issue moves to In Progress                                             | Branch, base branch, staleness result                            |
| **Hurdle**    | Blocked, a plan or approach changed, CI failed on a cause that isn't a typo, or scope grew | What happened, what you did, whether you need the owner          |
| **Decision**  | The owner or a record settled something mid-build                                          | The decision and where it's written                              |
| **Stickler**  | Each round of the check                                                                    | Head SHA, `Conforms` or the departures                           |
| **PR opened** | The pull request is open                                                                   | Link, base branch                                                |
| **Merged**    | The pull request merged                                                                    | Link, merge commit, then the issue moves to Done where it should |

A fast-path issue logs **Started**, **PR opened** and **Merged**, plus any **Hurdle**.

Small problems that aren't this change's work, such as a warning, a flake or slow tooling, don't go in the log. Run the `log-improvement` skill and mention the entry in one line when you report.

## Linear project status

The project's state moves only at these events. Each event also gets a status update (`save_status_update`) from the project's page, one short paragraph with a health of on track, at risk or off track.

| Event                                | Project state | Status update                                                    |
| ------------------------------------ | ------------- | ---------------------------------------------------------------- |
| First issue starts                   | In Progress   | Started: the branch and the first issue                          |
| A milestone's last issue is Done     | In Progress   | The milestone, what it proves, the next one                      |
| A hurdle the owner should know about | In Progress   | At risk or off track, the cause, what you need                   |
| Every issue is Done                  | In Progress   | Ready for review: the pull request to `main`                     |
| The owner merges to `main`           | Completed     | Shipped: the merge commit and the retrospective, if there is one |

## The check before a pull request

`review-issue` builds the contract from the issue and runs `stickler` on the finished, pushed branch. The branch must already pass `pnpm run typecheck`, `lint`, `format:check`, `test` and, for a journey change, `test:end-to-end`. Stickler isn't a bug hunt: CI and review bots cover that.

- `Conforms to the contract`: open the pull request, with the table in the description.
- `N departures`: fix them, commit, and run it again on the new head. After three rounds without `Conforms`, stop and tell the owner.

### Fast path

An issue skips Stickler only when **both** are true: it has the Linear label `Fast path`, and its "Groomed against" has the `Fast path:` line. Either alone means the full path. Delivery also drops back to the full path, removes the label and says so in a **Hurdle** comment, when the diff:

- changes more than 250 lines (`git diff --numstat <base>...HEAD`, added plus deleted);
- touches `packages/storage/` migrations, authorization middleware, or a runtime `dependencies` entry in any `package.json`; or
- needs a change the issue's commands don't cover.

CI and the commands the issue names are the gate. Run each of them and put the output in the pull request.

## Retrospective

After the owner merges a project to `main`, if it merged two or more issues together, `retrospective` reads the work-log comments, the status updates, the pull requests and the session logs. It writes a note in the vault's `Retrospectives/` only when the evidence shows a hurdle, a re-plan, repeated Stickler rounds, a decision record, or the owner correcting the approach. Otherwise it adds one line to the project saying none was warranted. It never writes a note from memory.

## What the agent can and can't merge

`scripts/merge-into-project-branch.ts <pull request number>` is the only merge path. It reads the pull request and refuses anything whose base isn't `project/<slug>`, then turns on auto-merge. `.claude/settings.json` denies every other route Claude Code has. The rulesets in `.github/rulesets/` hold the same line on GitHub's side. Codex has no deny rules, so the instruction is the only guard there.
