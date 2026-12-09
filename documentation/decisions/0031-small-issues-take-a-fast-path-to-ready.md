# 0031. Small issues that Jev classifies and the owner approves take a fast path to Ready

- Date: 2026-12-08
- Status: Accepted
- Amended 2026-12-09 by [0040](0040-agents-merge-into-project-branches-and-the-owner-merges-main.md): an approved fast-path issue also gets the Linear label `Fast path`. Delivery checks the label and the stamp together and skips the Stickler review only when both are there.

## Choice

This narrows [0025](0025-definition-of-ready.md) and [0026](0026-junior-engineer-review-gates-ready.md) for small `NL` issues. Like 0026, it leaves those records in force for everything else.

- **The check:** while grooming, after reading an issue, run `pnpm run --silent classify-issue-size` with the issue's identifier, title and description as JSON on standard input. The script asks TypeSafe's Jev model (pinned to `jev-1.14.0`) one yes-or-no question per fact, and gets a probability back for each:
  - **Kinds of small change:** a copy-only edit, a version bump of a package already in use, development tooling that never ships, or a small tweak to something that already exists.
  - **Disqualifiers:** a new package that runs in the deployed app, sign-in or data ownership, stored data, a change to a user journey or a new screen, a choice left open, or more than one separate change.
- **The decision is code, not Jev:** the issue qualifies only when at least one kind of small change is above 0.7 and every disqualifier is below 0.3. Anything between 0.3 and 0.7 sends the issue to the full path, and so does an API error. The table lives in `scripts/issue-size/decide.ts` and all question wording in `scripts/issue-size/questions.ts`.
- **The owner approves:** the verdict is a proposal. The groomer shows it, and the issue takes the fast path only when the owner agrees. The owner can send any issue to the full path.
- **The light checklist:** a fast-path issue needs a one-sentence outcome, the exact commands that prove it, and a "Groomed against" section, so the pickup staleness check still works. It skips the story, the prototype, the relations (unless it has a prerequisite) and the junior engineer loop.
- **The stamp:** `Fast path: approved by owner, <kinds> (<model>), YYYY-MM-DD` takes the place of the `Junior engineer:` line. A re-groom clears it and classifies the issue again.
- **Dependencies:** bumping a package already in use and adding development-only tooling qualify. A new runtime package doesn't, because it needs its own decision record.
- **Tests still apply:** the fast path skips grooming steps, not [0022](0022-tests-with-every-change.md). A tweak that changes behavior still ships with its test.
- **Vitest arrives now:** the repository's own scripts are tested with Vitest in plain Node (`pnpm run test`). The Worker's tests will join as a workerd project, as [0009](0009-test-stack.md) says.

## Why

A label rename or a version bump doesn't need a user story, a prototype screenshot and at least two Sonnet reviews. Running every issue through the full loop makes the cheapest changes the slowest ones to get started.

Asking Jev small factual questions, with the decision in code, keeps the rule visible and testable. A single "is this small?" question would hide the reasons. The thresholds fail closed: an unsettled answer costs a full grooming, never a skipped one. All 19 probe cases, seven of them held out from tuning, landed on the expected path.

Turned down:

- **Let the groomer judge size:** the same blind spot 0026 exists to catch. A groomer who knows the change thinks it's small.
- **Jev decides alone:** the owner already decides Ready. A classifier that moved issues by itself would take that away.
- **Any dependency qualifies:** a new runtime library is an architectural choice that `CLAUDE.md` says needs a record.
- **Stamp only, no checklist:** pickup's staleness check would have nothing to compare against.

## Costs

- Every grooming pass sends issue titles and descriptions to TypeSafe, a third party, using the owner's `TYPESAFE_API_KEY`. Issues mustn't carry secrets or personal data.
- Grooming needs network access and the key. Without them, every issue takes the full path.
- The thresholds were tuned on 18 made-up issues, because `NL` had none yet. They need checking against real ones.
- A model change can move answers, so the model is pinned. Moving to a new Jev, or changing a question or threshold, means re-running `pnpm run --silent probe-issue-size` first. Its cases live in `scripts/issue-size/probe-cases.json`.
- Vitest is now a dependency before the app exists.

## Where it applies

`groom-backlog`, `check-readiness`, `documentation/definition-of-ready.md`, `documentation/linear-templates.md` and `scripts/issue-size/`. `plan-work` and project bodies are unchanged: projects always take the full path.

## Reopen when

A fast-path issue comes back from whoever builds it with a question the junior engineer would have caught. Or the owner overrides the verdict on more than one issue in ten, in either direction.
