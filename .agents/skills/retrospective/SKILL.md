---
name: retrospective
description: Use after a Narrowleaf body of work that merged two or more Linear issues together, usually a finished project, or when the owner asks for a retrospective. Reads the Linear work log, status updates, pull requests and session logs, decides whether anything is worth keeping, and writes a note in the vault's Retrospectives folder only if so. Not for a single issue, and not for a small recurring problem (log-improvement).
---

# Retrospective

Writes to `Retrospectives/` in the Narrowleaf vault through the `obsidian-vault` skill. Read its "Retrospectives" section for the properties. This skill owns the evidence, the decision to write and the note's shape. The existing note, `Narrowleaf planning and grooming retrospective`, is the model.

## Gotchas

- **Two or more issues.** One issue's story is in its own comments. A retrospective is for the pattern across several.
- **Deciding not to write is a result.** If the evidence shows nothing worth keeping, don't write a note. Add one line to the project's last status update, "No retrospective warranted: <the evidence you checked>", and stop.
- **Evidence, not memory.** Every claim cites something you read: a comment, a status update, a pull request, a session. Say how you counted, and that counts are approximate. Never invent a number or a quotation.
- **Never copy secrets or personal details** from a session log into the vault. Redact tokens, keys, cookies and email addresses.
- **Findings aren't issues yet.** Propose follow-up work to the owner. Create an issue (`plan-work`) only on a yes, then link it under `follow-ups`.
- **Small recurring problems go to `log-improvement`.** Link the improvement notes from the retrospective instead of repeating them.

## Steps

1. **Define the scope.** List the issues, the project, the pull requests and the dates. Confirm there are at least two issues.
2. **Collect evidence.**
   - Linear: each issue's comments with `list_comments`, and the project's status updates with `get_status_updates`.
   - GitHub: `gh pr list --state merged --search "<branch or issue ids>"` for each pull request, its review comments and the check history.
   - Sessions: the transcripts for the branches in scope. Use `mcp__ccd_session_mgmt__search_session_transcripts` and `list_sessions` where the client has them, or the project's transcript folders under `~/.claude/projects/` and `~/.codex/sessions/`. Search for the issue ids and branch names, then read the sessions around the events below.
   - Vault: `Improvements/` notes with a `found-in` in this scope.
3. **Look for these.** Each is a finding only if you can cite it.
   - A **Hurdle** comment, an at-risk or off-track status update, or a plan that changed.
   - An issue that took Stickler more than one round, or the same kind of departure on more than one issue.
   - CI that failed more than once for the same cause.
   - A moment where the owner corrected the approach, or a session redid work.
   - An issue that was split, re-groomed, reopened or found stale.
   - A decision record added or amended during the work.
   - A grooming or delivery step that cost much more than it caught.
4. **Decide.** If none holds, take the "no retrospective warranted" exit from the gotchas. Otherwise go on.
5. **Draft the note** in `Retrospectives/`, with a name that says what it covers. Follow the model: how you found the friction, then for each finding **What happened**, **Why**, **What we changed** (or proposed) and **Where it lives**. Set `held-on` to today, `scope`, `decisions` (wikilinks), `follow-ups` (links, empty until the owner agrees to any) and leave `review-on` blank. Write with the `obsidian-vault` skill's scripts, creating the file exclusively.
6. **Verify.** Read it back, check the property order, and run `obsidian vault=Narrowleaf unresolved verbose format=json` for links you added. `Retrospectives.base` lists it, so don't rebuild an index.
7. **Report.** Give the owner the note's title and its three most important findings, and ask which follow-ups to turn into work.
