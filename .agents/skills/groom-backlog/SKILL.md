---
name: groom-backlog
description: Use when the owner wants to groom one or more Narrowleaf Linear issues toward Ready, turn lightweight intake into implementation-ready issues with or without a project, or re-groom a Ready issue that went stale.
---

# Groom the backlog

Takes `NL` issues to Ready, one at a time, by working through `documentation/definition-of-ready.md` with the owner. Read that file and `documentation/linear-templates.md` first.

## Gotchas

- **The owner decides Ready.** Ask before every move to Ready, and stop the pass whenever they say stop.
- **Ask as you go, not at the end.** Use `AskUserQuestion` (in Codex, ask the owner directly) for each open question: two to four options, the recommendation first and marked "(Recommended)", and the cost of each. Batch the related questions for one issue into one call. Write each answer into the issue before going on. Don't ask about anything a decision record or `CLAUDE.md` already settles.
- **No decision issues.** A question gets settled inside the issue that needs it.
- **Record only what you read.** "Groomed against" lists the paths the research actually relied on, decision records included. A path you didn't open doesn't go in it.
- **The junior engineer blocks Ready, except on the fast path.** Don't offer to move an issue to Ready until `junior-engineer` has passed the finished issue (a fresh reviewer too, if it touches authorization or isolation), unless it took the fast path below. Its last line is either `N open questions` or `Passes: …`, and anything other than `Passes` is a no.
- **One answer, every issue.** When an answer touches more than one issue, write it into every affected draft before sending any back for review. If it is a shared project decision, also record it in the project's "Owner decisions" list. For a shared name in a project with a contract, record it in a new contract commit that lists the issues it reopens (`documentation/decisions/0032-contract-before-issues.md`).
- **Answer before you ask.** Answer the junior engineer's questions yourself when the repository, a decision record or the mockup settles them, and write the answer into the issue. Bring the owner only real choices.
- **The fast path fails closed.** Jev's verdict is a proposal, never a move. An unsettled answer, a failed call or a missing `TYPESAFE_API_KEY` means the full path, and so does anything grooming finds that the classifier missed.
- **Edit in place.** Use `save_issue` with `patch` to update the existing issue, preserving the owner's report, rationale, evidence, links and attachments. Read back each change. Relations are append-only, so remove a wrong edge with `removeBlocks` or `removeBlockedBy`.

## Steps

1. **Build the queue.** List the `NL` issues in Backlog, oldest first. A Backlog issue that already has a "Groomed against" section was groomed before, so start it with the staleness check from `check-readiness`. If the owner named issues, use only those. If they ask for stale ones too, add the Ready issues that fail the staleness check. Show the queue and ask where to start.
2. **For each issue:**
   1. Run `git fetch` and note `git rev-parse origin/main`. Read the issue, its comments, relations, and evidence; the decision records that touch it; and the code and documentation it depends on. For screen changes, read the matching screens on the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc). For a project issue, read the project and its contract if it has one. If decision 0032 requires a contract, verify that it has merged before proceeding. If it is missing or unmerged, stop grooming that issue before drafting execution details, leave it in Backlog, and tell the owner what is missing. Groom standalone issues against the same readiness checklist and leave the project field empty. If the issue conflicts with an accepted record, stop and tell the owner.
   2. **Classify its size.** Pipe `{"identifier", "title", "description"}` as JSON to `pnpm run --silent classify-issue-size` and save the output under `tmp/`. If `path` is `fast`, show the owner `qualifiedBy` and ask with `AskUserQuestion` (in Codex, ask directly) whether to take the fast path (recommended) or the full path. If it's `full`, say why in one line, from `reasons`, and go on. On the fast path, add the one-sentence outcome, exact verification commands, any native `blocked by` relations, and "Groomed against" with the `Fast path:` line. Follow the light checklist in the definition of ready, then skip steps 3 to 9 and go to step 10's question.
   3. **Write the execution details.** Use the full issue template to turn the intake report into a draft that fits one pull request. For user-facing work, add a user story and name the Playwright spec. For other work, write a one-sentence outcome. Add requirements that bound the work, binary acceptance criteria, and exact verification commands or named external checks. Name the applicable Vitest tests. When a project contract applies, cite its merged commit and add the "Before you start" check and contract acceptance criterion. Include those two checks only for issues that use a project contract.
   4. Ask the open questions and write each answer into the issue. Keep unresolved questions in "Open questions" and keep the issue in Backlog while they remain. Remove the section when all answers are recorded.
   5. If it won't fit one pull request, propose a split, and create the new issues in Backlog with relations once the owner agrees.
   6. **Prototype.** For a change to a screen, capture each relevant screen or state from the canvas with a browser tool, upload it (`prepare_file_upload`) and embed it under "Prototype". If you can't capture it, ask the owner to attach it. Write "None" when no screen changes.
   7. **Relations.** Add any missing `blocks` and `blocked by` edges, including one to the issue behind any unmerged work the research relied on.
   8. **Groomed against.** Write the commit, today's date, any unmerged work and the paths. Leave "Junior engineer" empty. On a re-groom, replace the whole section.
   9. **Junior engineer loop.** Follow "The junior engineer review" in the definition of ready:
      1. Save any screenshots under `tmp/`. Spawn `junior-engineer` with the draft, recent comments, the "blocks" and "blocked by" issues with their states, cited decision record paths, and any screenshot paths. For a project issue, include the project's outcome, milestones, "Owner decisions", and contract path when available.
      2. The reviewer sorts its questions into kinds. Add the pointer for each `answered` one. Answer each `missing` one from the repository, the contract or a record. Ask the owner each `decision` one with `AskUserQuestion`. Write every answer into the issue, and into every other draft it touches.
      3. Send the revised draft to the same reviewer with `SendMessage` (in Codex, resume the same agent thread). Repeat until it passes.
      4. **Only for an issue that touches authorization or isolation:** spawn a fresh `junior-engineer` on the finished issue. If it asks anything, go back to step 2 with that reviewer. Other issues pass on the first reviewer's pass.
      5. Count every round, any fresh pass included. After five rounds without a pass, stop. Show the owner the open questions and ask whether to keep going, split the issue or leave it in Backlog.
   10. On a junior engineer pass, write `Junior engineer: passed, <N> rounds, <today>` into "Groomed against". A fast-path issue already has its `Fast path:` line and never gets this one. Either way, show the finished issue and ask: "Move NL-x to Ready?" Move it only on a yes. If it has an open blocker, say so: it can still be Ready.
3. **Re-grooming a stale issue:** read the diff from its recorded commit, ask only about what changed, update the issue, rewrite "Groomed against", classify it again, and run the junior engineer loop again unless it takes the fast path. It stays Ready if it still fits. If it doesn't, ask whether to move it back to Backlog.
4. **Report the pass:** the issues moved to Ready, the ones still in Backlog and why, any splits, and the next issue in the queue.
