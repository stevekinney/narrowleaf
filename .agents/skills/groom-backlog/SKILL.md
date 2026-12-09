---
name: groom-backlog
description: Use when the owner wants to groom Narrowleaf Linear issues toward Ready, either a pass through every ungroomed Backlog issue in NL or one named issue, or to re-groom a Ready issue that went stale. Classifies each issue's size with Jev and offers small ones a fast path, asks the owner each open question as it comes up, writes the answers into the issue, loops with the junior-engineer agent until it has no more questions, records what the issue was groomed against, and moves an issue to Ready only when the owner agrees.
---

# Groom the backlog

Takes `NL` issues to Ready, one at a time, by working through `documentation/definition-of-ready.md` with the owner. Read that file and `documentation/linear-templates.md` first.

## Gotchas

- **The owner decides Ready.** Ask before every move to Ready, and stop the pass whenever they say stop.
- **Ask as you go, not at the end.** Use `AskUserQuestion` (in Codex, ask the owner directly) for each open question: two to four options, the recommendation first and marked "(Recommended)", and the cost of each. Batch the related questions for one issue into one call. Write each answer into the issue before going on. Don't ask about anything a decision record or `CLAUDE.md` already settles.
- **No decision issues.** A question gets settled inside the issue that needs it.
- **Record only what you read.** "Groomed against" lists the repository paths the research relied on and the vault records by number and revision timestamp. Use the Narrowleaf `obsidian-vault` skill to read the records and their metadata.
- **The junior engineer blocks Ready, except on the fast path.** Don't offer to move an issue to Ready until `junior-engineer` has passed the finished issue (a fresh reviewer too, if it touches authorization or isolation), unless it took the fast path below. Its last line is either `N open questions` or `Passes: …`, and anything other than `Passes` is a no.
- **One answer, every issue.** When an answer touches more than one issue, add it once to the project's "Owner decisions" list (or, for a shared name, to a new contract commit), write it into every affected draft in the same step, and only then send any of them back for review. Reviewers otherwise find the same gap one issue at a time.
- **Shared names live in the contract.** If grooming needs a name the project's contract doesn't have, it goes into a new contract commit that lists the issues it reopens, never into the issue alone (“0032 Contract before issues”).
- **Answer before you ask.** Answer the junior engineer's questions yourself when the repository, a decision record or the mockup settles them, and write the answer into the issue. Bring the owner only real choices.
- **The fast path fails closed.** Jev's verdict is a proposal, never a move. An unsettled answer, a failed call or a missing `TYPESAFE_API_KEY` means the full path, and so does anything grooming finds that the classifier missed.
- **Edit in place.** Use `save_issue` with `patch` so the owner's own text survives. Relations are append-only, so remove a wrong edge with `removeBlocks` or `removeBlockedBy`.

## Steps

1. **Build the queue.** List the `NL` issues in Backlog, oldest first. A Backlog issue that already has a "Groomed against" section was groomed before, so start it with the staleness check from `check-readiness`. If the owner named issues, use only those. If they ask for stale ones too, add the Ready issues that fail the staleness check. Show the queue and ask where to start.
2. **For each issue:**
   1. Run `git fetch` and note `git rev-parse origin/main`. Read the issue, its comments, relations and images; the decision records that touch it; the code and documentation it depends on; and the matching screens on the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc). If it conflicts with an accepted record, stop and tell the owner.
   2. **Classify its size.** Pipe `{"identifier", "title", "description"}` as JSON to `pnpm run --silent classify-issue-size` and save the output under `tmp/`. If `path` is `fast`, show the owner `qualifiedBy` and ask with `AskUserQuestion` (in Codex, ask directly) whether to take the fast path (recommended) or the full path. If it's `full`, say why in one line, from `reasons`, and go on. On the fast path, follow "The fast path for small issues" in the definition of ready: fill in the light checklist, write "Groomed against" with the `Fast path:` line, then go to step 10's question. Skip steps 3 to 9.
   3. Find the gaps against the checklist: the story or verification commands, requirements, acceptance criteria, prototype, size, relations and any open questions.
   4. Ask the open questions, write the answers into the issue, and remove its "Open questions" section.
   5. If it won't fit one pull request, propose a split, and create the new issues in Backlog with relations once the owner agrees.
   6. **Prototype.** For a change to a screen, capture each relevant screen or state from the canvas with a browser tool, upload it (`prepare_file_upload`) and embed it under "Prototype". If you can't capture it, ask the owner to attach it. Write "None" when no screen changes.
   7. **Relations.** Add any missing `blocks` and `blocked by` edges, including one to the issue behind any unmerged work the research relied on.
   8. **Groomed against.** Write the commit, today's date, any unmerged work, the repository paths and the decision numbers and revisions. Leave "Junior engineer" empty. On a re-groom, replace the whole section.
   9. **Junior engineer loop.** Follow "The junior engineer review" in the definition of ready:
      1. Save the screenshots under `tmp/`. Spawn `junior-engineer` with the draft, the context packet (the "blocks" and "blocked by" issues with their states, the project's outcome and milestones, the project's "Owner decisions", recent comments), the project contract path, the relevant text from every decision the issue cites, and the screenshot paths.
      2. The reviewer sorts its questions into kinds. Add the pointer for each `answered` one. Answer each `missing` one from the repository, the contract or a record. Ask the owner each `decision` one with `AskUserQuestion`. Write every answer into the issue, and into every other draft it touches.
      3. Send the revised draft to the same reviewer with `SendMessage` (in Codex, resume the same agent thread). Repeat until it passes.
      4. **Only for an issue that touches authorization or isolation:** spawn a fresh `junior-engineer` on the finished issue. If it asks anything, go back to step 2 with that reviewer. Other issues pass on the first reviewer's pass.
      5. Count every round, any fresh pass included. After five rounds without a pass, stop. Show the owner the open questions and ask whether to keep going, split the issue or leave it in Backlog.
   10. On a junior engineer pass, write `Junior engineer: passed, <N> rounds, <today>` into "Groomed against". A fast-path issue already has its `Fast path:` line and never gets this one. Either way, show the finished issue and ask: "Move NL-x to Ready?" Move it only on a yes. If it has an open blocker, say so: it can still be Ready.
3. **Re-grooming a stale issue:** read the diff from its recorded commit, ask only about what changed, update the issue, rewrite "Groomed against", classify it again, and run the junior engineer loop again unless it takes the fast path. It stays Ready if it still fits. If it doesn't, ask whether to move it back to Backlog.
4. **Report the pass:** the issues moved to Ready, the ones still in Backlog and why, any splits, and the next issue in the queue.
