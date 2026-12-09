# 0025. A Linear issue is Ready only when it is groomed against a recorded commit and can prove itself

- Date: 2026-12-08
- Status: Accepted

## Choice

Narrowleaf issues and projects in the Linear team `NL` follow [the definition of ready](../definition-of-ready.md). In short:

- New issues start in Backlog. They move to Ready when the owner agrees they pass the checklist.
- An issue fits one pull request. User-facing work has a user story and a named Playwright spec, and other work names the exact commands that prove it. Every issue has binary acceptance criteria, a screenshot of the prototype it builds (or "None"), and native "blocks" and "blocked by" relations.
- Questions are settled during grooming, asked with `AskUserQuestion` and written into the issue. They never become separate decision issues.
- Every Ready issue records the `origin/main` commit, the date, any unmerged work it relied on, and the paths its research relied on, including decision records.
- At pickup, an issue is stale if a listed path changed or moved, a relevant decision record changed, the mockup looks different from its screenshot, or it was groomed more than 14 days ago. A stale issue is re-groomed in place.
- Ready means groomed, not unblocked. Pickup skips any issue with an open blocker.
- A project is Ready when it has an outcome, why it matters, where it sits in the sequence, non-goals, milestones, every story mapped to issues, and at least one Ready issue with no open blocker.

## Why

Issues are groomed well before they are built, while the codebase is changing quickly. Recording the commit and the paths turns "is this research still true?" into a `git diff` instead of a guess. A Playwright story makes "done" something a test can show, not an opinion. Settling questions inside the issue keeps the answer next to the work that needs it.

Turned down:

- **Ready means unblocked:** groomed-but-blocked issues would sit in Backlog and look like ungroomed ones.
- **A Playwright story for every issue:** scaffolding and CI have no user journey, and an invented story proves nothing.
- **Recording the mockup's version id:** more to fill in during triage. The screenshot is enough for a visual comparison.
- **A per-grooming comment instead of a description section:** the current baseline would be whichever comment is newest, which is easy to miss.
- **Decision issues:** a question parked in its own issue goes unanswered while the work that needs it waits.

## Costs

- Grooming takes longer: someone has to list the paths and take the screenshots.
- The path list is only as good as whoever wrote it. The 14-day limit catches some of what it misses, at the cost of re-checks that find nothing.
- The mockup check is a visual comparison, not a mechanical one.
- This departs from the workspace's "Execution boundary" and "Feature project" templates, which ask for a Work Type label and decision issues. `NL` uses its own templates in [`linear-templates.md`](../linear-templates.md).

## Where it applies

Every issue and project in the Linear team `NL`, and every skill or agent that creates, grooms or picks up `NL` work.

## Reopen when

Two or more issues in a row are picked up, pass the stale check, and still turn out to rest on research that no longer holds. Or most re-groomings are triggered by the 14-day limit and find nothing changed.
