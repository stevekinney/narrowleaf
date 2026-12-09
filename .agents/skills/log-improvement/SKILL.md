---
name: log-improvement
description: Use when you notice a small, non-blocking problem while working on Narrowleaf, such as a warning, an intermittent failure, a subtle flake, slow tooling or a rough edge in the development or deployment environment, or when the owner asks to log one. Searches the vault's Improvements log for an existing entry, updates it, and creates a note only when none matches. Not for a bug in the change you are making (fix it) or for work that needs a Linear issue now (use plan-work).
---

# Log an improvement

Writes to `Improvements/` in the Narrowleaf vault, through the `obsidian-vault` skill. Read its "Improvements" section for the properties, their values and their order. This skill owns the workflow and the note body only.

## Gotchas

- **Search before you write.** A second note for the same problem splits its occurrence count and hides how often it happens. Always run the search below first.
- **Respect `intentional: true`.** The owner already decided to live with it. Don't raise it, don't suggest a fix, and don't propose a Linear issue. Bump the count quietly and move on. The one exception: if `impact` has clearly grown past what **Why we accept this** covers, surface it once and ask whether to flip the flag.
- **Don't log what you should fix.** A failure in the change you're making, or a broken test you caused, is work, not an improvement.
- **Never log secrets.** Redact tokens, keys, cookies, email addresses and other personal details from messages and evidence.
- **Keep it small.** A few lines of evidence and one sentence of cause. If the problem needs a plan, tell the owner and let them promote it; link the Linear issue under `follow-ups` afterwards.
- **Logging is silent work.** Don't stop what you're doing. Mention each entry you created or updated in one line in your final answer, with its title.

## Steps

1. **Search.** Run each from the vault's point of view, bounded with `timeout 30`:
   1. `obsidian vault=Narrowleaf search:context query="<signature>" limit=10` using the exact message, warning text or test name.
   2. If that finds nothing, search two or three symptom words, then narrow by `area` and `category` in the results.
   3. Open the closest candidates and compare the symptom and evidence, not only the title.
2. **A note matches: update it.** Re-read it first, then:
   - Add 1 to `occurrences` and set `last-seen` to today.
   - Append a dated bullet to **Log** with where it showed up (branch, PR, issue or command).
   - Fold new detail into **Symptom**, **Evidence** or **Suspected cause and possible fix**; don't leave it only in the log.
   - Raise or lower `impact` if the new evidence changes it, and say why in the log bullet.
   - If `status` was `resolved`, set it back to `open`, clear `resolved-on`, and note the regression in the log.
   - Set `modified` from `scripts/timestamp.sh` in the `obsidian-vault` skill. Keep `created`.
3. **Two notes are close but not the same** (similar signature, different area or cause): create the new one and link each to the other under **Suspected cause and possible fix**. Say so in your one-line mention.
4. **Nothing matches: create a note.** Give it a unique, readable title that names the symptom, with no date prefix, and create the file exclusively. Set `status: open`, `intentional: false`, `occurrences: 1`, and `first-seen` and `last-seen` to today. The `signature` is the short, stable string you searched for. Fill the body from the template below.
5. **The owner says to leave it alone.** Set `intentional: true`, write **Why we accept this** in place of **Suspected cause and possible fix**, and keep `status` as it was. Reverse it by setting `intentional: false` and restoring the cause section.
6. **Verify.** Read the note back and check that the first properties are in the documented order. Run `obsidian vault=Narrowleaf unresolved verbose format=json` for links you added. `Improvements.base` updates itself, and the root `+index.md` already links to it, so don't rebuild an index unless the folder was just created (then run the root `build-index.sh` as `obsidian-vault` describes).

## Note body

```markdown
# <Title>

## Symptom

What you saw, with the exact message or behavior.

## Evidence

The command, a short log excerpt, and a link to the run or PR. Redact secrets.

## Suspected cause and possible fix

One or two sentences. Replace this section with **Why we accept this** when `intentional` is `true`.

## Log

- 2026-12-09: First seen on `branch-name` while running `pnpm run test`.
```
