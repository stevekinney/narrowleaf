# Linear templates

These are the bodies of the `NL` issue and project templates. The Linear connector can't create templates, so paste each one into Linear by hand under **Settings › Teams › Narrowleaf › Templates**. When the [definition of ready](definition-of-ready.md) changes, update this file and the templates in Linear together.

## Issue template

Name: **Narrowleaf issue**. Default status: Backlog.

```markdown
## Before you start

- [ ] After `git fetch origin`, `git grep -n <a name only this issue adds> origin/main -- documentation/<project>-contract.md` prints a line. If it prints nothing, the contract commit hasn't merged: stop.

<!-- Remove this section for an issue in a project without a contract. -->

## Story

As someone who …, I can … so that ….

<!-- Non-user-facing work: replace the story with one sentence on the outcome. -->

## Requirements

-

## Acceptance criteria

- [ ]
- [ ] The diff doesn't touch `documentation/<project>-contract.md`.

## Verification

- Playwright: `tests/…`
- Vitest: `…`
- Other checks:

## Prototype

<!-- Screenshot of each screen or state this builds, or "None". -->

## Open questions

<!-- Remove this section once every question is answered. An issue with open questions stays in Backlog. -->

## Scope (optional)

- Included:
- Not included:

## Groomed against

- Commit:
- Date:
- Unmerged work relied on: none
- Junior engineer:
- Paths:
- Decisions: none | <record number and vault revision timestamp>
- Created by blockers:
```

## Fast-path issue body

For an issue that took [the fast path](definition-of-ready.md#the-fast-path-for-small-issues). Paste it over the issue template's body; it doesn't need its own Linear template.

```markdown
## Outcome

One sentence.

## Verification

-

## Groomed against

- Commit:
- Date:
- Unmerged work relied on: none
- Fast path:
- Paths:
- Decisions: none | <record number and vault revision timestamp>
```

## Project template

Name: **Narrowleaf project**. Default status: Backlog.

```markdown
## Outcome

One sentence that someone could observe.

## Why it matters

What this unlocks, and what goes wrong without it.

## Sequence

- Depends on:
- Unblocks:

## Non-goals

-

## Milestones

1.

## Stories

| Story | Issues |
| ----- | ------ |
|       |        |

Junior engineer:
```
