---
name: deliver-issue
description: Use when the owner asks to build, implement, deliver or pick up a Ready Narrowleaf Linear issue (NL-123). Takes it from the pickup check through the build and the Stickler gate to an open pull request, logging milestones in Linear comments, and merges it into its project branch when it has one. Not for planning (plan-work), grooming (groom-backlog) or a whole project (deliver-project).
---

# Deliver an issue

Read [`documentation/delivery-workflow.md`](../../../documentation/delivery-workflow.md) first: it holds the base-branch table, the work-log events and the fast-path rules this skill follows. The decision is [0040](../../../documentation/decisions/0040-agents-merge-into-project-branches-and-the-owner-merges-main.md). Invoking this skill is the owner's request to commit, push and open the pull request.

## Gotchas

- **Never merge into `main`.** Only the owner does. The one merge you may run is `pnpm run merge-into-project-branch <number>`, and it refuses anything else. Don't try `gh pr merge`; it's denied.
- **Read the whole issue, comments included.** Use `get_issue`, then `list_comments`. A decision made in a comment binds you as much as the description does.
- **The work log is milestones and hurdles.** Not commits, test runs or passing checks. Three lines at most per comment.
- **A hurdle is a comment, not a silent retry.** If you changed the plan, hit a failure that isn't a typo, or found the scope was bigger, say so in Linear before you go on.
- **Small problems aren't this change's work.** A warning, a flake or slow tooling goes to `log-improvement`, in one line in your report. A bug in what you're building is yours to fix.
- **Fast path needs both marks.** The label `Fast path` and the `Fast path:` line in "Groomed against". One without the other means the full path.
- **Never skip the hook.** Lefthook runs on commit. Fix what it reports, as `CLAUDE.md` says.

## Steps

1. **Read.** `CLAUDE.md`, `documentation/decisions/README.md` and every record the issue's paths touch. Read the issue and its comments in full. Name the records you rely on.
2. **Pickup check.** Run "Checking an issue at pickup" in `documentation/definition-of-ready.md`. For an issue in a project, compare against `origin/project/<slug>` as well as `origin/main`: sibling issues have already changed the code on the project branch, and a path changed by an issue that is now Done is expected, not stale. The issue must be Ready, every blocker must be Done, and it must not be stale. If it fails, stop and tell the owner why. Re-grooming is `groom-backlog`'s job, so offer it rather than doing it here.
3. **Pick the gate and the base.**
   - The gate is the **fast path** only if the issue has the `Fast path` label and the `Fast path:` line. Say which gate you chose, and why when the two marks disagree.
   - The base is `origin/main` when the issue has no project, otherwise `origin/project/<slug>`. If that branch doesn't exist yet, stop: `deliver-project` creates it.
4. **Branch.** `git fetch origin && git checkout -B nl-<number>-<short-slug> origin/<base>`. In a worktree other than the main checkout, install with `LEFTHOOK=0 pnpm install`.
5. **Start.** Move the issue to In Progress and comment **Started** with the branch, the base and the staleness result. Don't touch the project's state: `deliver-project` does that.
6. **Build.** Follow the issue's requirements and `CLAUDE.md`. Every behavior change adds a Vitest test, and a changed journey updates its Playwright spec ([0022](../../../documentation/decisions/0022-tests-with-every-change.md)). Comment **Hurdle** or **Decision** as they happen.
7. **Check.** Run `pnpm run typecheck`, `lint`, `format:check`, `test`, and `test:end-to-end` when a journey changed. Fix failures before going on.
8. **Gate.**
   - **Full path:** commit, push the branch, then run `review-issue`. It returns `Conforms to the contract` or a count of departures. Fix the departures and run it again on the new head.
   - **Fast path:** run every command the issue names and keep the output. Then check the tripwires in "Fast path" in the workflow document. If one trips, remove the label, comment **Hurdle** and take the full path.
9. **Open the pull request.** Title `NL-<number> <issue title>`. The body has the Linear link, `Closes NL-<number>` for an issue with no project or `Part of NL-<number>` for one in a project, a short summary, the criteria table from Stickler (or the fast-path command output), and the commit the issue was groomed against. Move the issue to In Review and comment **PR opened**.
10. **Merge or hand over.**
    - **No project:** stop. Tell the owner the pull request is ready for them to merge. Linear closes the issue when they do.
    - **In a project:** run `pnpm run merge-into-project-branch <number>`. It turns on auto-merge, and GitHub merges when `checks` passes. Don't poll CI. If the client has a pull request monitor, bind the pull request to it and wait for its report. When the merge lands, move the issue to Done and comment **Merged** with the link and the commit.
11. **Report** in a few lines: what was built, the gate's result, the pull request link, and any improvement entries you logged.
