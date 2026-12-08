---
name: obsidian-vault
description: Use when the owner says "put this in my second brain", or asks to write, find, read, file, move, rename or delete a note in the Narrowleaf Obsidian vault. Covers where the vault is, the frontmatter every note carries, the +index.md file in every folder, quick capture to Inbox, and doing every file operation through the Obsidian CLI. Not for decision records, which stay in documentation/decisions/.
---

# Obsidian vault

"My second brain" means the Narrowleaf Obsidian vault. Its path is in `CLAUDE.local.md` at the repository root, which isn't in Git. Read that file directly: Codex doesn't load it, and a worktree doesn't have it. If it's missing, read it from the main worktree (the first entry in `git worktree list`). If there's still no path, ask the owner for it.

Every command takes the vault by name: `obsidian vault=Narrowleaf <command> …`.

## Gotchas

- **An unknown vault fails quietly.** The CLI prints `Vault not found.` and still exits 0. Run `obsidian vault=Narrowleaf vault info=path` once per session and check that it matches the path in `CLAUDE.local.md`. If it prints `Vault not found.`, Obsidian isn't running or hasn't opened the vault yet. Ask the owner to open it. Don't fall back to writing files on disk.
- **Read the help before you move, rename or delete.** Run `obsidian help move`, `obsidian help rename` or `obsidian help delete` first, every time. The CLI changes, so trust that output over this file.
- **Never use `mv`, `rm`, `git mv` or Finder in the vault.** Use `obsidian move`, `obsidian rename` and `obsidian delete`, so Obsidian rewrites links and keeps file history. `delete` sends the note to Obsidian's trash. Never pass `permanent` unless the owner asks for it in so many words.
- **Every folder has its own `+index.md`.** Always use `path=` for an index, never `file=`, and link one with its path: `[[Research/+index|Research]]`. Every other note name has to be unique across the vault, because links use the bare name.
- **`file=` resolves the way a wikilink does, and `path=` is exact.** Use `path=` for anything you're about to change.
- **A dialog in Obsidian hangs the CLI.** A rename or move waits forever if Obsidian asks "Update links?". This vault sets `alwaysUpdateLinks` to avoid that, so check `obsidian vault=Narrowleaf eval code="app.vault.getConfig('alwaysUpdateLinks')"` returns `true` before a move or rename. Wrap CLI calls in `timeout 30`. If one hangs anyway, read the dialog with `dev:dom selector=".modal" text` and tell the owner what it says.
- **Content values use `\n` for newlines.** For a long note, create it with the frontmatter only, then build the body with `append`, or write the file with your file tools. Creating and editing note text is fine either way. Only moves, renames and deletes have to go through the CLI. The CLI turns every `\n` into a newline, so text that has to keep a literal backslash-n has to be written with file tools.

## Frontmatter

Every Markdown file in the vault opens with exactly these four properties, in this order:

```yaml
---
description: One sentence saying what this note is for, written for the index.
created: 2026-12-08T14:05:00-08:00
modified: 2026-12-08T14:05:00-08:00
type: research
---
```

- `description` is the line the folder's `+index.md` shows. Write it so someone scanning the index knows whether to open the note. Keep it to one sentence, with no trailing link.
- `created` and `modified` are local date-times with an offset, stored as text. Obsidian's `datetime` type can't hold an offset, so never pass `type=datetime`. Set them with `property:set name=modified value="$(scripts/timestamp.sh)"`. Set `created` once. Set `modified` on every change to the note, including a move or rename.
- `type` is one of `note`, `research`, `meeting`, `reference` or `index`. A template carries the type of the notes it makes.
- Don't add any other property unless the owner asks for one.

## Layout

| Folder         | Holds                                                              | Default `type`   |
| -------------- | ------------------------------------------------------------------ | ---------------- |
| `Inbox/`       | Anything captured before it has a home                             | any              |
| `Notes/`       | Working notes and ideas                                            | `note`           |
| `Research/`    | Spikes, comparisons and findings, with their sources               | `research`       |
| `Meetings/`    | Conversations and the decisions or actions from them               | `meeting`        |
| `Reference/`   | Facts to look up later: settings, commands, how-tos                | `reference`      |
| `Screenshots/` | Issue screenshots, videos and their gallery notes, named `NL-12 …` | `reference`      |
| `Templates/`   | One template per type, used by `create template=`                  | the one it makes |

Folders go at most two levels deep. File names are readable titles, such as `Passkey sign-in research.md`. Don't use kebab-case or date prefixes. The vault root also holds `+index.md`, `Home.base` (a dashboard) and `CLAUDE.md`.

## Write

1. **Search before you write.** Run `obsidian vault=Narrowleaf search query="<key words>" limit=10` and read the indexes of the likely folders. If a note already covers the subject, update it and bump its `modified`. Don't create a duplicate.
2. **Pick the folder.** If it's obvious, use it. If not, use `Inbox/`. Capture never waits on a filing decision.
3. **Create the note** from its type's template, then fill in the frontmatter and the body:

   ```sh
   obsidian vault=Narrowleaf create path="Research/Passkey sign-in research.md" template=research
   ```

   The template fills in both timestamps. Set the `description` with `property:set`, which quotes it when it needs quoting. Then append the body.

4. **Link it.** Add `[[wikilinks]]` to the related notes you found in step 1. When it makes sense, add a link back from them too, and bump their `modified`.
5. **Rebuild the index** of the folder you wrote to (see [Indexes](#indexes)).
6. **Report** the note's path and its description.

## Find and read

Go from cheapest to most expensive, and stop when you have the note:

1. Read `+index.md` at the root, then the index of the likely folder: `obsidian vault=Narrowleaf read path="Research/+index.md"`.
2. Search the text: `obsidian vault=Narrowleaf search:context query="<words>" limit=10`.
3. Follow the graph: `backlinks`, `links`, and `base:query path=Home.base view="Recently modified"`.
4. Read the note itself with `read path=…`.

## Move, rename and delete

1. Run `obsidian help <command>` and read it.
2. Run the command with `path=`, for example `obsidian vault=Narrowleaf move path="Inbox/Passkey notes.md" to="Research/"`.
3. After a move or rename, bump the note's `modified`. Then run `obsidian vault=Narrowleaf unresolved` and fix any link it lists that you caused.
4. Rebuild the index of every folder that gained or lost a file: both of them, for a move.
5. Before a delete, run `backlinks path=…`. If anything links to the note, tell the owner what links to it and ask first.

**Filing the Inbox:** for each note in `Inbox/`, pick its folder and `type`, move it there, and then rebuild the indexes of `Inbox/` and of each folder that got a note.

## Indexes

Every folder except `Templates/` has a `+index.md`. It lists the folder's subfolders and then its notes, each with its description. Never edit an index by hand. Regenerate it with:

```sh
.agents/skills/obsidian-vault/scripts/build-index.sh Narrowleaf "Research"
.agents/skills/obsidian-vault/scripts/build-index.sh Narrowleaf ""   # the vault root
```

The script runs inside Obsidian through `obsidian eval`. It reads each note's `description` from Obsidian's metadata cache and writes the index. It keeps the index's `created`, and it bumps `modified` only when the listing has changed. It skips the index itself, `Templates/`, attachments and anything that isn't Markdown. It prints every note that has no `description`. Fix those notes, then run it again.

When a folder's own description would change, edit the `description` in that folder's `+index.md`, then rebuild its parent's index.

## Bases dashboard

`Home.base` at the root has the views `Inbox`, `Recently modified` and `By type`. It reads the frontmatter, so it stays correct as long as the frontmatter does. Don't list it in the indexes.
