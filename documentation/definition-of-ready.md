# Definition of ready

Narrowleaf's work lives in the Linear team **Narrowleaf** (`NL`). A new issue starts in **Backlog**. It moves to **Ready** only when it passes the checklist below and the owner says it's ready. Ready means the issue is groomed. It doesn't mean it can start: pickup skips any Ready issue with an open blocker.

Three skills in `.agents/skills/` (linked from `.claude/skills/`) do this work: `plan-work` breaks a body of work into a project, milestones and Backlog issues; `check-readiness` checks one issue or project and reports; `groom-backlog` takes issues to Ready with the owner.

The decision behind this is [0025](decisions/0025-definition-of-ready.md). The issue and project bodies to paste into Linear are in [`linear-templates.md`](linear-templates.md).

## An issue is ready when

1. **It fits one pull request.** One branch and one pull request, reviewable in one sitting. Larger work is split into several issues or becomes a project.
2. **It proves itself in one of two ways.**
   - **User-facing work** (it changes what a person sees or does in the browser) has a user story, "As someone who …, I can … so that …", and names the Playwright spec that will prove the story from start to finish.
   - **Other work** (scaffolding, CI, deployment, migrations, tooling) names the exact commands or checks that prove it's done, such as `pnpm exec vitest run …`, a CI job or a production smoke check.
3. **It has requirements and acceptance criteria.** Each criterion is binary: it either passed or it didn't, with no reviewer judgment. Every behavior change also needs the Vitest coverage [0022](decisions/0022-tests-with-every-change.md) asks for.
4. **It shows the prototype that informed it.** For a change to a screen, upload a screenshot of each screen or state from the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc) that the issue builds. Write "None" when no prototype applies.
5. **Every open question is settled in the issue.** Questions are answered during grooming and the answers are written into the issue. They don't become separate decision issues. An issue with an open question stays in Backlog.
6. **Its relations are native.** Every prerequisite is a Linear "blocked by" relation, and every issue it unblocks is a "blocks" relation. A dependency that is only described in prose doesn't count.
7. **It records what it was groomed against.** See the next section.

## The "Groomed against" section

Every Ready issue ends with this section:

```markdown
## Groomed against

- Commit: `<full SHA of origin/main>`
- Date: YYYY-MM-DD
- Unmerged work relied on: none | <branch or pull request>
- Paths:
  - `documentation/decisions/0004-durable-object-per-person.md`
  - `packages/storage/source/owner-store.ts`
```

- **Commit** is `git rev-parse origin/main` after `git fetch`, at the time of grooming.
- **Paths** lists every file, folder and decision record that the research read and relied on. List decision records here too, because the staleness check uses this list to notice when a record changes.
- **Unmerged work.** If the research relied on a branch or pull request that hasn't merged yet, name it and add a "blocked by" relation to its issue. Once it merges, pickup counts the issue as stale and re-grooms it against the new `main`.

Re-grooming replaces this section. Linear's description history keeps the earlier versions.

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
   - A listed decision record changed, or a new record's "Where it applies" covers this work. Check `git log <commit>..origin/main -- documentation/decisions/`.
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

Open questions are settled while the issues are groomed. They don't become decision issues.

## How grooming runs

Grooming is a conversation with the owner. Ask with `AskUserQuestion` (in Codex, ask directly) as each question comes up: two to four concrete options, the recommendation first and marked "(Recommended)", and what each option costs. Write each answer into the issue before going on. Check the decision records first, as `CLAUDE.md` says, and stop if the issue conflicts with an accepted record.
