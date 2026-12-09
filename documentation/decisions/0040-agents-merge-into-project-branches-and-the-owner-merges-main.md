# 0040. Agents merge into project branches on their own, and only the owner merges into main

- Date: 2026-12-09
- Status: Accepted
- Amends [0031](0031-small-issues-take-a-fast-path-to-ready.md): a fast-path issue also carries a Linear label, and the label turns off delivery review.

## Choice

How ready work is built, checked and merged is in [the delivery workflow](../delivery-workflow.md). The rules:

- **Branches.**
  - An issue with no Linear project branches off `main` and opens its pull request against `main`.
  - An issue in a project branches off `project/<project-slug>` and opens its pull request against that branch.
  - The project branch is created from `main` when the project's first issue starts. One pull request, from the project branch into `main`, closes the project.
- **Who merges.**
  - The agent merges pull requests into `project/**` branches, through `scripts/merge-into-project-branch.ts`, which turns on auto-merge so GitHub merges when `checks` passes.
  - The owner merges everything into `main`, issue pull requests and project pull requests alike. The project pull request uses a merge commit, so each issue stays one commit on `main`. Issue pull requests use squash.
- **How it's enforced.**
  - Two GitHub rulesets, kept in `.github/rulesets/`: `main` requires a pull request and the `checks` status check, with no bypass; `project/**` requires the same and blocks force pushes.
  - `Checks` also runs on pull requests into `project/**`.
  - `.claude/settings.json` denies `gh pr merge`, `gh api` calls to a merge endpoint, direct pushes to `main` and the PR-monitor's auto-merge tool, so the script is the only merge path.
- **Stickler gates every pull request.** Before a pull request opens, the `stickler` agent (Opus, high effort, read-only) checks the diff against the issue's acceptance criteria, decisions and out-of-scope list. A fast-path issue skips it: its label `Fast path` and its `Fast path:` line in "Groomed against" must both be present, and the build drops to the full gate if the diff outgrows the fast path.
- **Linear tracks it.**
  - Issue comments are a work log of milestones and hurdles only.
  - The project's state moves only at big events, and each milestone or hurdle gets a status update.
  - An issue in a project is Done when it merges into the project branch. Dependents can start then. Done doesn't mean live: that's the project reaching `main`.
- **Retrospectives.** When a project merges two or more issues together, the `retrospective` skill reads the work log and the session logs and writes a note in the vault only if they show something worth keeping.

This replaces the `CLAUDE.md` rule that an issue's builder may squash-merge to `main` when its project grants it.

## Why

Merging into `main` deploys to production, so that step stays with the owner. A project branch gets the owner out of the loop for work that can't reach production, without making them read each issue. They review the project once, at the end, with each issue's check results attached.

Stickler gives the issue's own text a say before review. CI and review bots read every diff but never read the issue. A fast-path issue's contract is a sentence and its proving commands, which CI already runs, so a second reader adds little.

Turned down:

- **A bot account or GitHub App for the agent:** gives a real approval count on `main`. It costs a token to store and rotate, for a solo owner who can already click merge.
- **Convention only:** one wrong command deploys to production.
- **Done only when the work reaches `main`:** `definition-of-ready.md` skips any issue with a blocker that isn't Done, so a project's chain of issues would stall.
- **Squashing the whole project:** loses the one-issue-per-commit history, so a revert takes the whole project.
- **Stickler on every issue, fast path included:** a full Opus run to compare a one-line change with a one-line issue.

## Costs

- The agent holds the owner's GitHub login. Rulesets stop mistakes, not a determined agent: it could edit the script or the settings file. The deny rules guard Claude Code only, and Codex has no equivalent guard.
- A ruleset with no bypass also ends the owner's own direct pushes to `main` and merges with failing checks.
- `main` has no approval count: a solo author can't meet one. The owner merging is the approval.
- A long-lived project branch drifts from `main`. Bringing `main` in means a pull request from `main` into the branch, merged with a merge commit, because a project branch can't be rebased or force-pushed.
- Stickler costs an Opus run per full-path issue.
- The `Fast path` label and the `Fast path:` line have to stay in step. A mismatch fails closed, to the full path.
- CI runs on every issue pull request into a project branch, as well as on the final one.

## Where it applies

`documentation/delivery-workflow.md`, `.agents/skills/` (`deliver-issue`, `deliver-project`, `review-issue`, `retrospective`, and the fast-path steps in `groom-backlog` and `check-readiness`), `.claude/agents/stickler.md` and its Codex twin, `.claude/settings.json`, `.github/`, `scripts/merge-into-project-branch.ts`, and the Git section of `CLAUDE.md` and `AGENTS.md`.

## Reopen when

A pull request reaches `main` without the owner merging it. Or Stickler passes issues whose pull requests then need changes for something in the issue's own criteria. Or a project branch needs `main` merged in more than once. Or the owner says the end-of-project review is too large to read.
