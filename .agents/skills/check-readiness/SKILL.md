---
name: check-readiness
description: Use to check whether one Narrowleaf Linear issue (NL-123) or project passes the definition of ready, or whether a Ready issue has gone stale since it was groomed, for example before picking it up. Report only; it changes nothing in Linear. Not for fixing what it finds (use groom-backlog).
---

# Check readiness

Checks one `NL` issue or project against `documentation/definition-of-ready.md` and reports what passes and what doesn't. Read that file first. This skill only reads and reports. It never writes to Linear.

## Gotchas

- **Ready doesn't mean unblocked.** Report open blockers separately: a groomed issue that is still blocked passes readiness, but it can't be picked up.
- **Staleness needs the current `main`.** Run `git fetch` before any diff. A rename shows as `D` because the new path isn't in the list.
- **The mockup check is a visual comparison.** Open the canvas, look at the screens the screenshots show, and say whether they look different. Don't claim it as a mechanical check.

## Issue

1. Read the issue with its relations, comments and images (`get_issue` with `includeRelations`, `list_comments`, and `extract_images` for the screenshots).
2. Check each item and mark it pass or fail, with the reason:
   - Fits one pull request.
   - A user story and a named Playwright spec if it's user-facing; otherwise, exact verification commands.
   - Requirements, and binary acceptance criteria.
   - A prototype screenshot, or "None" when no screen changes.
   - No open questions left in the body or comments.
   - Prerequisites are native relations, not prose.
   - A complete "Groomed against" section: commit, date, unmerged work, repository paths and decision revisions.
   - A recorded junior engineer pass (`Junior engineer: passed, …`). This skill reports whether the line is there. It doesn't run the reviewer.

   An issue whose "Groomed against" has a `Fast path: approved by owner, …` line took the fast path instead. Check only the light checklist from "The fast path for small issues" in the definition of ready: an outcome sentence, exact verification commands, "blocked by" relations for any prerequisite, and a complete "Groomed against" section with the `Fast path` line. Report it as a fast-path issue. Don't fail it for a missing story, prototype or junior engineer line.

3. **Mechanical checks.** Run these rather than judging them by eye, and report each as pass or fail. A check whose section the issue doesn't have, because it took the fast path or its project has no contract, is reported as not applicable, never as a fail:
   - If the issue has a "Before you start" check, its `git grep … origin/main -- …` prints something, so the contract commit it relies on has merged.
   - The commit under "Groomed against" is on `main`: `git merge-base --is-ancestor <commit> origin/main`.
   - Nothing in the body or comments names a `tmp/` path. Builders never see `tmp/`.
   - If the issue has a `Blocked by` / `Blocks` header line, it matches the issue's Linear relations in both directions. Either way, check that every prerequisite named in the body is a native relation.
   - Every repository path under "Paths" exists on `main`, apart from those on the `Created by blockers:` line. For older issues, check former decision paths against the vault by record number.
   - Linear's copy kept what the draft meant: no `\u` escape turned into a raw character, no broken code span, no reference turned into a link it shouldn't be. If the draft file is in `tmp/`, diff it against `get_issue`'s description.

4. **Blockers:** list each "blocked by" issue and its status.
5. **Staleness**, when "Groomed against" exists:

   ```sh
   git fetch
   git log --oneline <commit>..origin/main -- <paths>
   git diff --name-status <commit>..origin/main -- <paths>
   ```

   Use the Narrowleaf `obsidian-vault` skill and follow the decision comparison in the definition of ready. Run the Git check on repository paths only. For older issues, resolve former decision paths by record number and compare the content at the grooming commit. If the vault is unavailable, report that the decision check could not be verified before pickup.

   An issue is stale if a listed repository path changed or moved, a relevant decision changed or was added, the named unmerged work merged, the mockup looks different, or the grooming date is more than 14 days old.

6. **Report:** whether the issue is ready, whether it's blocked and whether it's stale. List each failing item and each stale signal with its evidence, such as the commits that touched each path. End with the next step: "groom it", "re-groom it", "wait for NL-x" or "pick it up".

## Project

Read the project, its milestones and its issues. Check the outcome, why it matters, the sequence, the non-goals, the milestones, that every story maps to issues with relations set, that at least one issue is Ready with no open blocker, and that the description ends with a junior engineer pass. Report each item as pass or fail, then list the issues that aren't Ready.
