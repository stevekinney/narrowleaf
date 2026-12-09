# Definition of ready

Narrowleaf's work lives in the Linear team **Narrowleaf** (`NL`). A new issue starts in **Backlog**. It moves to **Ready** only when it passes the checklist below and the owner says it's ready. Ready means the issue is groomed. It doesn't mean it can start: pickup skips any Ready issue with an open blocker.

Three skills in `.agents/skills/` (linked from `.claude/skills/`) do this work: `plan-work` breaks a body of work into a project, milestones and Backlog issues; `check-readiness` checks one issue or project and reports; `groom-backlog` takes issues to Ready with the owner.

The decisions behind this are “0025 Definition of ready”, “0026 Junior engineer review gates ready” and “0031 Small issues take a fast path to ready”. The issue and project bodies to paste into Linear are in [`linear-templates.md`](linear-templates.md). The [ticket flow diagram](https://claude.ai/artifact/4jRPWXpuJfCfFv1Wmzphop) shows the whole path on one page.

## An issue is ready when

1. **It fits one pull request.** One branch and one pull request, reviewable in one sitting. Larger work is split into several issues or becomes a project. Split while planning, before the first review: a draft over about 250 lines, or one that builds more than two screens, is too big.
2. **It proves itself in one of two ways.**
   - **User-facing work** (it changes what a person sees or does in the browser) has a user story, "As someone who …, I can … so that …", and names the Playwright spec that will prove the story from start to finish.
   - **Other work** (scaffolding, CI, deployment, migrations, tooling) names the exact commands or checks that prove it's done, such as `pnpm exec vitest run …`, a CI job or a production smoke check.
3. **It has requirements and acceptance criteria.** Each criterion is binary: it either passed or it didn't, with no reviewer judgment. Every behavior change also needs the Vitest coverage “0022 Tests with every change” asks for.
4. **It shows the prototype that informed it.** For a change to a screen, upload a screenshot of each screen or state from the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc) that the issue builds. Write "None" when no prototype applies.
5. **Every open question is settled in the issue.** Questions are answered during grooming and the answers are written into the issue. They don't become separate decision issues. An issue with an open question stays in Backlog.
6. **Its relations are native.** Every prerequisite is a Linear "blocked by" relation, and every issue it unblocks is a "blocks" relation. A dependency that is only described in prose doesn't count.
7. **It records what it was groomed against.** See the next section.
8. **The junior engineer has passed it.** A read-only reviewer running on Sonnet agrees that the issue meets this checklist and that a smaller model could build it in one go without asking anything. See [The junior engineer review](#the-junior-engineer-review).

An issue in a project with a contract also starts with a "Before you start" check that the contract commit is on `main`, and has a criterion that its diff doesn't touch the contract (“0032 Contract before issues”).

A small issue can take [the fast path](#the-fast-path-for-small-issues) instead.

## The "Groomed against" section

Every Ready issue ends with this section:

```markdown
## Groomed against

- Commit: `<full SHA of origin/main>`
- Date: YYYY-MM-DD
- Unmerged work relied on: none | <branch or pull request>
- Junior engineer: passed, <N> rounds, YYYY-MM-DD
- Paths:
  - `packages/storage/source/owner-store.ts`
- Decisions:
  - 0004, revision <vault note’s ISO 8601 modified timestamp>
```

- **Commit** is `git rev-parse origin/main` after `git fetch`, at the time of grooming.
- **Paths** lists the repository files and folders the research read and relied on.
- **Decisions** lists the vault record numbers and their current `modified` timestamps. Use `none` when no record applies. Keep private paths and note text out of Linear.
- **Unmerged work.** If the research relied on a branch or pull request that hasn't merged yet, name it and add a "blocked by" relation to its issue. Once it merges, pickup counts the issue as stale and re-grooms it against the new `main`.

- **Created by blockers** lists paths the issue relies on that its blockers create. At pickup, a change to one of them made by those blockers is expected, not staleness.
- **Junior engineer** is written only once the final review passes. Re-grooming replaces the whole section, so a re-groomed issue is reviewed again.
- **Fast path** replaces the "Junior engineer" line on an issue that took [the fast path](#the-fast-path-for-small-issues).

Re-grooming replaces this section. Linear's description history keeps the earlier versions.

## The fast path for small issues

A copy edit, a version bump, a piece of development tooling or a small tweak doesn't need the whole checklist (“0031 Small issues take a fast path to ready”).

1. **Classify it.** After reading the issue, pipe its identifier, title and description to the classifier:

   ```sh
   printf '%s' '{"identifier":"NL-12","title":"…","description":"…"}' | pnpm run --silent classify-issue-size
   ```

   It needs `TYPESAFE_API_KEY`. It prints `path` (`fast` or `full`), `qualifiedBy`, `reasons`, Jev's `answers` and the exact `request`. Save the output under `tmp/`. If the call fails, the issue takes the full path.

2. **The owner approves.** Show the verdict and its reasons. The issue takes the fast path only when the classifier says `fast` and the owner agrees. The owner can send any issue to the full path.
3. **The light checklist.** A fast-path issue needs:
   - one sentence on the outcome;
   - the exact commands that prove it, including the Vitest test or Playwright spec that “0022 Tests with every change” asks for if behavior changes;
   - "blocked by" relations only if it has a prerequisite;
   - a "Groomed against" section, with this line in place of "Junior engineer":

     ```markdown
     - Fast path: approved by owner, <qualifiedBy> (<model>), YYYY-MM-DD
     ```

   It skips the story, the prototype and the junior engineer review.

4. **Ready.** Ask the owner whether to move it to Ready.

Projects always take the full path. If grooming turns up anything the classifier missed, such as an open question or a second change, drop the issue back to the full path.

## Checking an issue at pickup

Before work starts on a Ready issue:

1. Skip it if any "blocked by" issue isn't Done.
2. Run `git fetch` and then the path check:

   ```sh
   git log --oneline <commit>..origin/main -- <paths>
   git diff --name-status <commit>..origin/main -- <paths>
   ```

3. The issue is **stale** if any of these is true:
   - A listed path was changed, renamed or deleted. A rename appears as `D` because the new path isn't in the list.
   - A listed decision is missing or its revision differs, or an unlisted record created or revised on or after the grooming date applies to this work. Compare with “Architecture decision records” in the Narrowleaf vault. For older issues that list a decision under Paths, compare the record’s substantive content from the grooming commit with the vault copy by number. A move or link rewrite alone leaves the recorded decision current. If the vault is inaccessible, report the decision check as unverified before pickup.
   - The screens on the mockup canvas look different from the uploaded screenshots. You compare them by eye.
   - Unmerged work that the research relied on has since merged.
   - The grooming date is more than **14 days** old.
4. If the issue is stale, re-groom it in place. Read the diff, ask the owner about anything that changed, update the issue and rewrite "Groomed against" with the current commit and date. If it still fits, it stays Ready. If it no longer does, move it back to Backlog.

## A project is ready when

A Linear project groups the issues that deliver one outcome. It moves from Backlog to Ready when:

1. **Outcome.** One sentence describes what the project achieves, as something a person could observe.
2. **Why it matters.** A short paragraph says what it unlocks and what goes wrong without it.
3. **Sequence.** It names the projects it depends on and the projects that depend on it, using native project relations where Linear supports them and a list in the description where it doesn't.
4. **Non-goals.** An explicit list of what the project won't deliver.
5. **Milestones.** The issues are grouped into milestones in delivery order, and each milestone ends in something that can be checked.
6. **Stories map to issues.** Every user story the project promises is covered by at least one issue, with "blocks" and "blocked by" relations set between the issues.
7. **One issue can start.** At least one issue is Ready and has no open blocker.
8. **The junior engineer has passed the project body.** The pass is recorded as a last line in the description: `Junior engineer: passed, <N> rounds, YYYY-MM-DD`.

Open questions are settled while the issues are groomed. They don't become decision issues.

## The junior engineer review

The `junior-engineer` agent (`.claude/agents/junior-engineer.md`, with its Codex twin in `.codex/agents/`) reads a draft the way the model that builds it will: it runs on Sonnet, has no Linear access and can't ask follow-up questions. It reads the repository and a context packet from the groomer, and ends every reply with either `N open questions` or `Passes: meets the definition of ready, and I have no more questions.`

1. When the groomer thinks an issue is ready, it sends the junior engineer the draft and a context packet: the "blocks" and "blocked by" issues with their states, the project's outcome, milestones and owner decisions, recent comments, the project contract path and the relevant text of the records the issue cites, and the screenshots saved under `tmp/`.
2. The reviewer tags each question `answered` (settled elsewhere; add the pointer), `missing` (a detail with one defensible answer) or `decision` (the owner's choice). Only `missing` and `decision` questions block a pass. The groomer answers `missing` ones from the repository, the contract, the records or the mockup, and sends `decision` ones to the owner through `AskUserQuestion`. Every answer goes into the issue, and into every other draft it touches, before any of them goes back for review.
3. The groomer sends the revised draft back to the **same** junior engineer, which re-checks only what changed.
4. **Only for an issue that touches authorization or isolation**, once that reviewer passes it, a **fresh** junior engineer reviews the finished issue from scratch, so the sign-off isn't anchored on the earlier rounds. If it raises questions, go back to step 2 with the fresh reviewer. Every other issue passes on the first reviewer's pass (“0026 Junior engineer review gates ready”, amended 2026-12-08).
5. After **five rounds** without a pass, stop. Show the owner what's still open and ask whether to keep going, split the issue or leave it in Backlog.
6. On a pass, write the "Junior engineer" line and ask the owner whether to move the issue to Ready.

`plan-work` runs one round on each drafted issue before its preview, so obvious gaps are fixed before anything is created. The full loop happens at grooming. A project body gets the same loop before the project moves to Ready.

## How grooming runs

Grooming is a conversation with the owner. Ask with `AskUserQuestion` (in Codex, ask directly) as each question comes up: two to four concrete options, the recommendation first and marked "(Recommended)", and what each option costs. Write each answer into the issue before going on. Check the decision records first, as `CLAUDE.md` says, and stop if the issue conflicts with an accepted record.
