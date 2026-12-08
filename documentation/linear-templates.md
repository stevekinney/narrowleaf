# Linear templates

These are the bodies of the `NL` issue and project templates. The Linear connector can't create templates, so paste each one into Linear by hand under **Settings › Teams › Narrowleaf › Templates**. When the [definition of ready](definition-of-ready.md) changes, update this file and the templates in Linear together.

## Issue template

Name: **Narrowleaf issue**. Default status: Backlog.

```markdown
## Story

As someone who …, I can … so that ….

<!-- Non-user-facing work: replace the story with one sentence on the outcome. -->

## Requirements

-

## Acceptance criteria

- [ ]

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
