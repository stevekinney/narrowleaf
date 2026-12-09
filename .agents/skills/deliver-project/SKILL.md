---
name: deliver-project
description: Use when the owner asks to build, deliver or run a Ready Narrowleaf Linear project, meaning a body of two or more issues. Creates the project branch, runs deliver-issue for each issue in dependency order into that branch, keeps the Linear project's state and status updates current, then opens the one pull request into main for the owner to merge. Not for a single issue (deliver-issue) or planning (plan-work).
---

# Deliver a project

Read [`documentation/delivery-workflow.md`](../../../documentation/delivery-workflow.md) first. Its tables say when the project's state moves and what each status update holds. The decision is [0040](../../../documentation/decisions/0040-agents-merge-into-project-branches-and-the-owner-merges-main.md).

## Gotchas

- **The project branch is shared and can't be rewritten.** Never rebase it or force-push it. The ruleset blocks both. Bring `main` in with a pull request from `main`, which `merge-into-project-branch` merges with a merge commit.
- **Only the owner merges into `main`.** That includes the final pull request. Open it, report it, stop.
- **Done means merged into the project branch.** It doesn't mean live. Dependent issues start as soon as their blockers are Done.
- **State moves at big events only.** The workflow document lists them. Everything else is an issue comment.
- **Run issues one at a time unless they are independent.** Two issues that touch the same files would conflict at the project branch. Parallel issues go in separate worktrees, and each one starts from the current branch tip.
- **A hurdle goes to the owner.** If an issue fails its gate three times, a blocker turns out to be wrong or the plan no longer fits, stop. Post an at-risk status update and ask.

## Steps

1. **Check the project.** Run `check-readiness` on it. It must be Ready, with its contract merged. Name the issues, their milestones and their order. List the issues that are Ready and unblocked.
2. **Create the project branch.** The slug is the project name in kebab-case without the `Narrowleaf ` prefix. `git fetch origin && git push origin origin/main:refs/heads/project/<slug>`. If it exists, use it and say so.
3. **Start the project.** Move the project to In Progress and post a **Started** status update that names the branch and the first issue. Do this once.
4. **Deliver each issue.** Pick a Ready issue with no open blocker, and run `deliver-issue` on it. It branches off the project branch and merges back into it. When it's Done:
   - If it finished a milestone, post a status update for the milestone.
   - Pick the next issue. Issues whose blockers are all Done are next. Re-run the staleness check on each one, because earlier issues have changed the code.
5. **Check on `main`.** Before the final pull request, run `git fetch origin`. If `main` has moved, open a pull request from `main` into the project branch, let CI pass, and merge it with `pnpm run merge-into-project-branch <number>`. Resolve conflicts on a branch off the project branch, not on `main`.
6. **Check the whole.** On the finished project branch, run `pnpm run typecheck`, `lint`, `format:check`, `test` and `test:end-to-end`. Then run `stickler` once on `git diff origin/main...HEAD`, with the project's outcome, stories and non-goals as the contract, so a gap between the issues and the outcome shows up before the owner reads it.
7. **Open the pull request into `main`.** Title: the project name. The body has the outcome, a table of issues with their pull request links and the gate each took, the Stickler result, and any hurdle. Post a **Ready for review** status update, and leave the project In Progress.
8. **Stop and report.** Give the owner the pull request link and the one line that matters: what to look at first. The owner merges it with a merge commit.
9. **After the owner merges.** Move the project to Completed and post a **Shipped** status update with the merge commit. Then run `retrospective` for the project. Delete nothing: the branch is deleted by the merge setting or by the owner.
