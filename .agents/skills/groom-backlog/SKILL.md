---
name: groom-backlog
description: Use when the owner wants to groom Narrowleaf Linear issues toward Ready, either a pass through every ungroomed Backlog issue in NL or one named issue, or to re-groom a Ready issue that went stale. Asks the owner each open question as it comes up, writes the answers into the issue, records what it was groomed against, and moves an issue to Ready only when the owner agrees.
---

# Groom the backlog

Takes `NL` issues to Ready, one at a time, by working through `documentation/definition-of-ready.md` with the owner. Read that file and `documentation/linear-templates.md` first.

## Gotchas

- **The owner decides Ready.** Ask before every move to Ready, and stop the pass whenever they say stop.
- **Ask as you go, not at the end.** Use `AskUserQuestion` (in Codex, ask the owner directly) for each open question: two to four options, the recommendation first and marked "(Recommended)", and the cost of each. Batch the related questions for one issue into one call. Write each answer into the issue before going on. Don't ask about anything a decision record or `CLAUDE.md` already settles.
- **No decision issues.** A question gets settled inside the issue that needs it.
- **Record only what you read.** "Groomed against" lists the paths the research actually relied on, decision records included. A path you didn't open doesn't go in it.
- **Edit in place.** Use `save_issue` with `patch` so the owner's own text survives. Relations are append-only, so remove a wrong edge with `removeBlocks` or `removeBlockedBy`.

## Steps

1. **Build the queue.** List the `NL` issues in Backlog, oldest first. A Backlog issue that already has a "Groomed against" section was groomed before, so start it with the staleness check from `check-readiness`. If the owner named issues, use only those. If they ask for stale ones too, add the Ready issues that fail the staleness check. Show the queue and ask where to start.
2. **For each issue:**
   1. Run `git fetch` and note `git rev-parse origin/main`. Read the issue, its comments, relations and images; the decision records that touch it; the code and documentation it depends on; and the matching screens on the [mockup canvas](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc). If it conflicts with an accepted record, stop and tell the owner.
   2. Find the gaps against the checklist: the story or verification commands, requirements, acceptance criteria, prototype, size, relations and any open questions.
   3. Ask the open questions, write the answers into the issue, and remove its "Open questions" section.
   4. If it won't fit one pull request, propose a split, and create the new issues in Backlog with relations once the owner agrees.
   5. **Prototype.** For a change to a screen, capture each relevant screen or state from the canvas with a browser tool, upload it (`prepare_file_upload`) and embed it under "Prototype". If you can't capture it, ask the owner to attach it. Write "None" when no screen changes.
   6. **Relations.** Add any missing `blocks` and `blocked by` edges, including one to the issue behind any unmerged work the research relied on.
   7. **Groomed against.** Write the commit, today's date, any unmerged work and the paths. On a re-groom, replace the section.
   8. Show the finished issue and ask: "Move NL-x to Ready?" Move it only on a yes. If it has an open blocker, say so: it can still be Ready.
3. **Re-grooming a stale issue:** read the diff from its recorded commit, ask only about what changed, update the issue, and rewrite "Groomed against". It stays Ready if it still fits. If it doesn't, ask whether to move it back to Backlog.
4. **Report the pass:** the issues moved to Ready, the ones still in Backlog and why, any splits, and the next issue in the queue.
