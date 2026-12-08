---
name: plan-work
description: Use when the owner wants to break a body of Narrowleaf work (a feature, a milestone, part of the roadmap) into a Linear project with milestones and issues in the NL team, before any of it is built. Produces a previewed project, milestones, Backlog issues and their blocking relations. Not for grooming existing issues (use groom-backlog) or checking one issue (use check-readiness).
---

# Plan work

Turns a body of work into a Linear project in the team `NL`: an outcome, milestones, Backlog issues and native "blocks" and "blocked by" relations. The rules come from `documentation/definition-of-ready.md`. Read it first, along with `documentation/linear-templates.md`.

## Gotchas

- **Everything starts in Backlog.** This skill never moves an issue or project to Ready. That needs `groom-backlog` and the owner's agreement.
- **No decision issues.** When a choice is open, ask now with `AskUserQuestion` (in Codex, ask the owner directly): two to four options, the recommendation first and marked "(Recommended)", and the cost of each. Write the answer into the issue it settles. If it can't be settled yet, the issue stays in Backlog and lists the question under "Open questions".
- **Relations are native.** Set `blocks` and `blockedBy` on `save_issue`. A dependency that is only in prose doesn't count. The connector can't set project-to-project relations, so write the sequence in the project description and tell the owner to add it in Linear if they want it on the roadmap.
- **One pull request per issue.** If an issue wouldn't fit one reviewable pull request, split it.
- **Check for duplicates first.** List `NL` projects and open issues before proposing new ones.

## Steps

1. **Orient.** Read `documentation/decisions/README.md` and every record that touches the work, the relevant code, and the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc). List existing `NL` projects and issues. Run `git fetch` and note `git rev-parse origin/main`.
2. **Settle the project.** Agree with the owner on:
   - **Outcome:** one sentence that someone could observe.
   - **Why it matters:** what it unlocks, and what goes wrong without it.
   - **Sequence:** which projects it depends on and which depend on it.
   - **Non-goals.**
   - **Milestones,** in delivery order, each ending in something that can be checked.
3. **Draft the issues.** Use the issue template. For each one:
   - A user story and a named Playwright spec if it's user-facing. Otherwise, the exact commands that prove it.
   - Binary acceptance criteria, its milestone, and, where it helps, what's in and out of scope.
   - Its `blocks` and `blocked by` edges.
   - Fill in the sections you can, and leave "Groomed against" empty. Grooming fills that in.
4. **One junior engineer round.** Spawn `junior-engineer` on each drafted issue, with the draft and the planned relations as its context packet. Fix whatever the plan itself can answer. Put the questions that need the owner into `AskUserQuestion`, or into the issue's "Open questions" section if they can wait for grooming. One round only: the full loop happens at grooming.
5. **Junior engineer on the project.** Run the full loop from "The junior engineer review" in the definition of ready on the project body, up to five rounds. Record the pass as the last line of the project description. If it hasn't passed, the project stays in Backlog and you report the open questions.
6. **Check the graph.** Every story in the project maps to at least one issue. There are no cycles. At least one issue has no blocker.
7. **Preview everything** in one message: the project body, the milestones, each issue's title, milestone and summary, and the dependency edges as a list (`NL-a → NL-b`). Wait for the owner's yes.
8. **Write in order.** Create the project (`save_project`, team `NL`, state Backlog), then the milestones (`save_milestone`), then the issues (`save_issue`, state Backlog, with project and milestone). Add relations once both ends exist. Read each one back and fix any mismatch.
9. **Report** the project link, the issue identifiers by milestone, and which issues are ready to groom first: the ones with no blocker.
