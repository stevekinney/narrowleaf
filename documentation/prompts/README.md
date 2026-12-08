# Prompts

The prompts that took Narrowleaf from an empty repository to its first set of decisions, mockups, conventions and Linear process. Each is generalized so it can start the same stage on another project. Replace anything in `<angle brackets>`.

They're in the order they ran. Several ran at the same time in separate sessions, and later stages lean on what earlier ones produced.

| Stage                                                                | What it produces                                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [01. Sketch the architecture](01-sketch-the-architecture.md)         | An artifact showing the stack for the smallest useful slice, refined through comments                          |
| [02. Set up decision records](02-set-up-decision-records.md)         | A documentation folder, architecture decision records, a scratch folder and the test stack                     |
| [03. Write the steel thread](03-write-the-steel-thread.md)           | One prompt that describes the first version, all the way to production                                         |
| [04. Mock up the first version](04-mock-up-the-first-version.md)     | A design canvas with desktop and phone screens, a theme, failure states and an accessibility pass              |
| [05. Set conventions and checks](05-set-conventions-and-checks.md)   | Naming and readability rules, ESLint, Prettier and a pre-commit hook that enforce them                         |
| [06. Choose the workspace layout](06-choose-the-workspace-layout.md) | A package manager, a workspace layout and a picture of the codebase a month out                                |
| [07. Write agent instructions](07-write-agent-instructions.md)       | `CLAUDE.md` and `AGENTS.md`, built from the other sessions, with standing orders                               |
| [08. Set up issue tracking](08-set-up-issue-tracking.md)             | A Linear team for the project                                                                                  |
| [09. Define ready](09-define-ready.md)                               | A definition of ready, issue templates and skills to plan, check and groom work                                |
| [10. Collect the prompts](10-collect-the-prompts.md)                 | This folder                                                                                                    |
| [11. Build the first slice](11-build-the-first-slice.md)             | A lead session that builds the shortest path to the Inbox list with a team of sub-agents (Narrowleaf-specific) |

## Habits that made these work

- **Ask, don't guess.** Most prompts end by asking the agent to raise open questions with `AskUserQuestion`, with a recommendation first. The answers then go into a decision record or the issue, so nobody asks twice.
- **Talk across sessions.** Separate sessions owned the architecture, the mockups and the conventions. When one stage affected another, the prompt told the agent to message the other session rather than guess what it had decided.
- **Review artifacts with comments.** Much of the steering happened in short comments pinned to one spot on an artifact, such as "Do we really need an ORM here?" Those are listed with each stage.
- **Send corrections mid-flight.** Follow-ups often arrived while the agent was still working. They're written here as separate prompts.
