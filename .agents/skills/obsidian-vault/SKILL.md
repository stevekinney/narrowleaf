---
name: obsidian-vault
description: Use to find, read, write, move, or delete Narrowleaf vault notes, including project notes, retrospectives and the improvement log. Architecture decisions live in the code repository.
---

# Narrowleaf vault

Read the vault name and path from the main checkout's untracked `CLAUDE.local.md` when the worktree lacks it. Find that checkout with `git worktree list`. Confirm the registered path with `obsidian vault=Narrowleaf vault info=path` before making changes. The CLI can print `Vault not found.` and still exit zero.

## Gotchas

- Target every command with `vault=Narrowleaf`. Use the exact vault-relative `path=` with its extension for reads and writes.
- Read `obsidian help <command>` before a move, rename or delete. Use those Obsidian commands so link updates and Trash work. Verify `app.vault.getConfig("alwaysUpdateLinks")` through Obsidian before moving or renaming. Bound calls with `timeout 30`.
- Check backlinks before deleting. Update affected links in scope. Use Obsidian's recoverable Trash and verify the result.
- For note text, create the file exclusively or use `obsidian create` without overwrite. Direct edits are fine for existing text. The CLI interprets literal backslash-n as a line break, so use file tools when content must preserve it.
- Use the full vault-relative path when linking a folder index, such as `[[Research/+index|Research]]`. Use the root `Decisions.base`, `Retrospectives.base` and `Improvements.base` for those folders. Give all other notes unique, readable titles and use bare wikilinks.

## Find and write notes

Start with the vault's `+index.md` and the likely folder index. Search with `obsidian vault=Narrowleaf search:context query="<words>" limit=10`. Follow `links` or `backlinks` as needed. A note that already covers the subject is the place to update it.

| Folder            | Holds                                          | Default type |
| ----------------- | ---------------------------------------------- | ------------ |
| `Decisions/`      | Archived copies of architecture decisions      | `reference`  |
| `Retrospectives/` | Workflow retrospectives and evidence           | `reference`  |
| `Reference/`      | Settings, commands and other facts to look up  | `reference`  |
| `Prompts/`        | Polished prompts and reusable prompt templates | `reference`  |
| `Research/`       | Spikes, comparisons and findings               | `research`   |
| `Improvements/`   | Small recurring problems: warnings, flakes     | `note`       |
| `Grand Plans/`    | Unpolished plans and early project ideas       | `note`       |

Use `Reference/` for project notes without a more specific home. Keep folders at most two levels deep. Use readable filenames without date prefixes.

Each Markdown file starts with the following properties in this order:

```yaml
---
description: One sentence saying what the note is for.
created: 2026-12-09T05:30:00-06:00
modified: 2026-12-09T05:30:00-06:00
type: reference
---
```

Use a local timestamp with an offset from `scripts/timestamp.sh` in this skill directory. Store timestamps as text. The supported types are `note`, `research`, `reference` and `index`. Keep `created` when editing and update `modified` on each edit, move or rename.

## Architecture decisions

Read and update architecture decisions in the code repository under `documentation/decisions/`. The vault's `Decisions/` folder and `Decisions.base` preserve historical copies and existing links. For planning, grooming and readiness checks, use the repository records at the recorded source commit.

## Retrospectives

Set `held-on` to the date of the retrospective and `scope` to the work it covers. List decision wikilinks in `decisions` and links to tracked work in `follow-ups`. Leave `review-on` blank until there is an agreed checkpoint. The root Base lists notes that have a `held-on` date.

## Improvements

One note per recurring problem in `Improvements/`, such as a warning, an intermittent failure, a flake or a rough edge in the development or deployment environment. The `log-improvement` skill owns the workflow (search for an existing note first, then update it or create one); this section owns the properties. The root `Improvements.base` lists the notes.

After the four base properties, set these in this order. Dates are `YYYY-MM-DD` text, like `held-on`.

| Property      | Values                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `status`      | `open`, `tracked` (a Linear issue exists) or `resolved`                                                                   |
| `category`    | `warning`, `flake`, `slowness`, `tooling`, `deployment`, `dependency` or `other`                                          |
| `area`        | `web`, `domain`, `storage`, `components`, `tests`, `continuous-integration`, `deployment`, `local-development`, `tooling` |
| `impact`      | `low`, `medium` or `high` (`high` blocks work or risks production)                                                        |
| `intentional` | `true` when the owner chose to live with it, otherwise `false`. Independent of `status`                                   |
| `occurrences` | A number, starting at 1                                                                                                   |
| `first-seen`  | The date it was first noticed                                                                                             |
| `last-seen`   | The date it last happened                                                                                                 |
| `signature`   | A short, stable string to match on: the core error text, warning text or failing test name                                |
| `found-in`    | Text: the branch, PR URL or issue key where it first appeared                                                             |
| `follow-ups`  | A list of Linear issue or PR links. Leave it empty until there are any                                                    |
| `resolved-on` | A date, blank until `status` is `resolved`                                                                                |

Use `type: note`. Name each note for its symptom. The body has **Symptom**, **Evidence**, **Suspected cause and possible fix** (**Why we accept this** when `intentional` is `true`) and **Log**. Don't rebuild an index for this folder.

## Rebuild indexes

After creating, moving or retiring notes, regenerate the Markdown indexes of the affected folders and their parent when its folder list changes. `Decisions/`, `Retrospectives/` and `Improvements/` use their respective Bases in place of Markdown indexes.

```sh
.agents/skills/obsidian-vault/scripts/build-index.sh Narrowleaf "Research"
.agents/skills/obsidian-vault/scripts/build-index.sh Narrowleaf ""
```

The script reads descriptions from Obsidian's metadata cache and lists any missing description. Fix those notes and retry. Read the note and index back, and check `obsidian vault=Narrowleaf unresolved verbose format=json` for links affected by the change.
