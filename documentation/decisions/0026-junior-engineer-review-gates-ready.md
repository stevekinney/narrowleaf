# 0026. A junior engineer review on Sonnet must pass an issue before it can be Ready

- Date: 2026-12-08
- Status: Accepted
- Amended 2026-12-08: for the steel-thread project, the owner waived the fresh final pass for issues not yet through it on this date. One junior-engineer pass is enough for those. Their `Junior engineer:` line ends `fresh pass waived by owner`. Every other issue and project keeps the fresh pass.
- Amended 2026-12-08, second time: the fresh pass is now required only for issues that touch authorization or isolation. The reviewer tags each question `answered`, `missing` or `decision`, and only the last two block a pass. In the first grooming pass the fresh reviewer mostly asked for more precision on answers the first reviewer had accepted, and added two to four rounds per issue.

## Choice

This adds one item to [0025](0025-definition-of-ready.md)'s checklist. An `NL` issue or project can move to Ready only after the `junior-engineer` agent passes it. The agent lives in `.claude/agents/junior-engineer.md`, with a Codex twin in `.codex/agents/junior-engineer.toml`.

- **What it is:** a read-only reviewer on Sonnet. It has no Linear tools and reads the repository plus a context packet from the groomer.
- **What it checks:** that the issue meets the definition of ready, and that a smaller model could build it in one go without asking anything.
- **What it returns:** every reply ends with either `N open questions` or `Passes: …`.
- **How the loop runs:**
  - The groomer answers each question from the repository when it can, asks the owner with `AskUserQuestion` when it can't, and writes every answer into the issue.
  - The same reviewer re-checks each revision.
  - Once it passes an issue that touches authorization or isolation, a fresh reviewer reviews the finished issue. Other issues pass on the first reviewer's pass.
  - After five rounds without a pass, the owner decides whether to keep going, split the issue or leave it in Backlog.
- **How a pass is recorded:** as `Junior engineer: passed, <N> rounds, <date>` in "Groomed against", or as the last line of a project's description. A re-groom clears it.
- **Where it runs:**
  - `groom-backlog` runs the full loop.
  - `plan-work` runs one round per drafted issue, and the full loop on the project body.
  - `check-readiness` reports whether the pass is recorded.

This project agent shadows the global `junior-engineer` inside this repository.

## Why

Ready issues will be built by Sonnet or Haiku with nobody to ask. The person grooming an issue knows what it means, so they can't see what's missing. A reviewer with the same limits as the builder can. Running it on Sonnet makes its confusion a realistic signal.

The fresh final pass guards against a reviewer that has followed every revision and now fills gaps from memory.

Turned down:

- **The global agent, unchanged:** it runs on Opus, which fills gaps a smaller model wouldn't. It also doesn't know Narrowleaf's checklist.
- **Opus or Haiku as the reviewer:** Opus passes too much. Haiku asks too much that the repository already answers.
- **Sending every question to the owner:** many are already answered in the repository.
- **No round limit:** a ticket that won't converge usually needs splitting, not another round.

## Costs

- Every issue takes at least one reviewer run, more when there are questions, so grooming is slower and costs more. Authorization and isolation issues take at least two.
- The project agent can drift from the global one.
- The Codex twin runs a different model (`gpt-6.1-terra`), so the two engines won't flag exactly the same gaps.

## Where it applies

Every `NL` issue and project on its way to Ready, and the `groom-backlog`, `plan-work` and `check-readiness` skills.

## Reopen when

Issues that passed review still come back with questions from whoever builds them. Or most reviews pass on the first round with no questions, which would mean the review is costing time without catching anything.
