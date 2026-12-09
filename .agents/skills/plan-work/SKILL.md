---
name: plan-work
description: Use when the owner wants to break a body of Narrowleaf work (a feature, a milestone, part of the roadmap) into a Linear project with milestones and issues in the NL team, before any of it is built. Writes and merges the project's contract first, then produces a previewed project, milestones, Backlog issues and their blocking relations. Not for grooming existing issues (use groom-backlog) or checking one issue (use check-readiness).
---

# Plan work

Turns a body of work into a Linear project in the team `NL`: a contract, an outcome, milestones, Backlog issues and native "blocks" and "blocked by" relations. The rules come from `documentation/definition-of-ready.md` and “0032 Contract before issues”. Read the two rules and `documentation/linear-templates.md` first. Use the Narrowleaf `obsidian-vault` skill to find the record.

## Gotchas

- **The contract comes before any issue.** Issues that invent their own names for shared things are the biggest source of review churn. Settle every shared name in the contract, merge it, and only then draft issues against that commit. An issue never edits the contract.
- **Split before review, not after.** A split after review rounds rewrites the headers and relations of every neighbouring draft. Split while drafting.
- **Everything starts in Backlog.** This skill never moves an issue or project to Ready. That needs `groom-backlog` and the owner's agreement.
- **No decision issues.** When a choice is open, ask now with `AskUserQuestion` (in Codex, ask the owner directly): two to four options, the recommendation first and marked "(Recommended)", and the cost of each. Write the answer into the issue it settles. If it can't be settled yet, the issue stays in Backlog and lists the question under "Open questions".
- **Relations are native.** Set `blocks` and `blockedBy` on `save_issue`. A dependency that is only in prose doesn't count. The connector can't set project-to-project relations, so write the sequence in the project description and tell the owner to add it in Linear if they want it on the roadmap.
- **Check for duplicates first.** List `NL` projects and open issues before proposing new ones.

## Steps

1. **Orient.** Use the Narrowleaf `obsidian-vault` skill to read “Architecture decision records” and the records that touch the work. Read the relevant code and the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc). List existing `NL` projects and issues.
2. **Settle the project.** Agree with the owner on:
   - **Outcome:** one sentence that someone could observe.
   - **Why it matters:** what it unlocks, and what goes wrong without it.
   - **Sequence:** which projects it depends on and which depend on it.
   - **Non-goals.**
   - **Milestones,** in delivery order, each ending in something that can be checked.
   - **The issue list:** one line each, sized so each fits one pull request (see step 5).
3. **Stack facts.** List every library behaviour the plan relies on, such as how the router handles a data URL or what a component renders. For each one, read the package source at the pinned version (`pnpm view`, `node_modules`) or run a short probe. Record the result, the package and version, and the file or probe it came from.
4. **Write the contract:** `documentation/<project>-contract.md`. It names every shared file, export, route, context key, table, binding and test helper the issues will touch, each with the issue that creates it, and ends with the stack facts. Settle the cross-cutting questions here, with the owner where they're real choices, so issues inherit the answers. Open a pull request for it and, once the owner agrees, merge it. Note the merge commit.
5. **Draft the issues** against that commit, using the issue template. For each one:
   - A user story and a named Playwright spec if it's user-facing. Otherwise, the exact commands that prove it.
   - Binary acceptance criteria, its milestone, and, where it helps, what's in and out of scope.
   - The template's "Before you start" check: `git grep -n <a name only this issue adds> origin/main -- documentation/<project>-contract.md` prints something, so it checks the merged contract rather than the working tree. Add the criterion that the diff doesn't touch the contract.
   - Its `blocks` and `blocked by` edges, and a `Created by blockers:` line for paths its blockers create.
   - **Split it now** if the draft runs past about 250 lines, builds more than two screens, or `pnpm run --silent classify-issue-size` gives reasons it won't fit one pull request.
   - Fill in the sections you can, and leave "Groomed against" empty. Grooming fills that in.
6. **One junior engineer round.** Spawn `junior-engineer` on each drafted issue, with the draft, the contract, the relevant text of the records it cites, and the planned relations as its context packet. Fix whatever the plan itself can answer. A question that changes a shared name goes into a new contract commit, never into one issue. Put the questions that need the owner into `AskUserQuestion`, or into the issue's "Open questions" section if they can wait for grooming. One round only: the full loop happens at grooming.
7. **Junior engineer on the project.** Run the full loop from "The junior engineer review" in the definition of ready on the project body, up to five rounds. Record the pass as the last line of the project description. If it hasn't passed, the project stays in Backlog and you report the open questions.
8. **Check the graph.** Every story in the project maps to at least one issue. There are no cycles. At least one issue has no blocker.
9. **Preview everything** in one message: the contract commit, the project body, the milestones, each issue's title, milestone and summary, and the dependency edges as a list (`NL-a → NL-b`). Wait for the owner's yes.
10. **Write in order.** Create the project (`save_project`, team `NL`, state Backlog), then the milestones (`save_milestone`), then the issues (`save_issue`, state Backlog, with project and milestone). Add relations once both ends exist. Read each description back and diff it against the draft before handing the issue to grooming. Correct any content difference and read it back again. In particular, check Unicode escapes, code spans and links.
11. **Report** the project link, the contract commit, the issue identifiers by milestone, and which issues are ready to groom first: the ones with no blocker.
