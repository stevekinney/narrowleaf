# 0011. Every name is kebab-case on disk, spelled out in full words, and never versioned

- Date: 2026-12-08
- Status: Proposed

## Choice

Three rules, for every name we choose.

**Kebab-case on disk.** Every file and directory name tracked by Git is lowercase words joined by hyphens: `owner-store.ts`, `inbox-item.tsx`, `0011-kebab-case-names-and-full-words.md`. Extensions and leading dots don't count (`.gitignore`, `vite.config.ts` and `wrangler.jsonc` pass). Route modules are named the same way, because routes are declared explicitly in `routes.ts` with `route("path", "routes/some-file.tsx")`; we don't use `@react-router/fs-routes`, whose `$id`, `_index` and dot-separated names can't be kebab-case.

**Full words.** Names say the whole word: `application`, not `app`; `documentation`, not `docs`; `configuration`, not `config`. This covers file and directory names, and identifiers we declare in code (variables, functions, parameters, types, properties, CSS custom properties, SQL tables and columns). The starting list of banned abbreviations, each with its replacement:

| Abbreviation                            | Write                                                     |
| --------------------------------------- | --------------------------------------------------------- |
| `app`, `apps`                           | `application`, `applications`                             |
| `doc`, `docs`                           | `document`, `documentation`                               |
| `config`, `conf`, `cfg`                 | `configuration`                                           |
| `tmp`, `temp`                           | `temporary`                                               |
| `src`                                   | `source`                                                  |
| `lib`                                   | `library`                                                 |
| `util`, `utils`                         | `utilities`                                               |
| `dir`                                   | `directory`                                               |
| `env`                                   | `environment`                                             |
| `ctx`                                   | `context`                                                 |
| `req`, `res`                            | `request`, `response`                                     |
| `err`, `e`                              | `error`, or `event`                                       |
| `props`                                 | `properties`                                              |
| `params`, `args`                        | `parameters`, `arguments`                                 |
| `fn`, `cb`                              | `function` or a name for what it does, `callback`         |
| `btn`, `nav`, `msg`                     | `button`, `navigation`, `message`                         |
| `idx`, `val`, `obj`, `str`, `num`, `el` | `index`, `value`, `object`, `string`, `number`, `element` |
| `pkg`, `db`, `prev`                     | `package`, `database`, `previous`                         |

The list lives in `linting/naming-rules.ts`, which every check reads, and grows when someone spots a new one. Single-letter loop counters such as `i` aren't on it.

**No versioned or hedged file names.** A file replaces the one it supersedes; Git keeps the history. No segment of a file or directory name may end in, or consist of, a version or status marker: `-2`, `-v2`, `-old`, `-new`, `-legacy`, `-deprecated`, `-copy`, `-backup`, `-bak`, `-orig`, `-final`, `-temp`, `-updated`, `-fixed`, `-alt`, `-next`, `-wip`, `-draft`. So `inbox-list-2.tsx` and `owner-store-legacy.ts` fail. A number is fine where it's part of the name's meaning: the leading number of a decision record (`0011-…`) and migration files numbered at the front (`0003-add-contexts.sql`).

**Exempt:**

- File names a tool requires: `README.md`, `LICENSE`, `AGENTS.md`, `CLAUDE.md`, `package.json`, `tsconfig.json`, `components.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `react-router.config.ts`, `wrangler.jsonc`, and the `SKILL.md` that Claude Code and Codex expect in each skill folder.
- Names that belong to someone else's API, where we use them rather than declare them: `this.ctx` and `env` on a Durable Object, `className`, `params` in a React Router loader's arguments, `process.env`. When we bind our own name to one of these, it's a full word: `const { params: parameters } = …` is not required, but `const environment = …` is.
- `tmp/`, the scratch folder at the repository root, by choice: it's a convention everyone recognizes and it's ignored by Git.
- Acronyms that read as words: `id`, `url`, `html`, `css`, `sql`, `json`, `api`, `mcp`, `oauth`, `uuid`.
- Generated shadcn components in `application/components/ui` keep their file names (already kebab-case) and are exempt from the identifier rule, so a regenerated component merges cleanly ([0003](0003-tailwind-and-shadcn-on-base-ui.md)). Code that wraps them follows the rule.

## Why

Agents and people both pattern-match on what's already in the repository. One spelling per concept means a search for `configuration` finds all of it, and no one has to remember whether this file said `cfg` or `config`. Kebab-case file names avoid case-only renames that macOS's case-insensitive file system turns into Git confusion.

Turned down:

- **Case conventions by file kind** (PascalCase components, camelCase utilities): two rules to remember and to check, for no gain in a codebase this size.
- **File-system routing from `@react-router/fs-routes`:** its naming conventions conflict with kebab-case, and an explicit `routes.ts` is easier to read anyway.

## Costs

- Code is longer: `request`, `response`, `properties`.
- Examples from documentation and generated code must be renamed when they're copied in.
- React Router names its source folder `app/` by default; we set `appDirectory: "application"` in `react-router.config.ts` and point `components.json` aliases at it. Records 0002, 0003 and 0006 still name `app/` paths; they get updated when the source layout is settled and scaffolded.
- The exemption list needs keeping up as tools are added.

## Enforcement

Three layers, because each misses something the others catch.

1. **A path check over `git ls-files`** (`scripts/check-names.ts`, run by `pnpm run lint` and in CI). It splits every tracked path into segments and fails on any segment that isn't kebab-case, that contains a banned abbreviation as a whole word, or that ends in a version or status marker. ESLint can't do this alone: it only sees files it lints, so it misses directories, Markdown, SQL, CSS and configuration files.
2. **ESLint for identifiers.** `eslint-plugin-unicorn`'s `name-replacements` rule (called `prevent-abbreviations` before unicorn 80) checks variables and declared properties, including words inside camelCase names (`appName` fails). Unicorn's own replacement list is switched off, because it maps `cfg` to `config`. The rule uses only the table above, and a short allow list in `eslint.config.ts` covers third-party names such as `tsconfigRootDir`. A local rule, `narrowleaf/file-name`, runs the path check on each linted file, so editors flag a bad file name as soon as the file is opened.
3. **Agent instructions.** A short "Naming" section in `CLAUDE.md` and `AGENTS.md` pointing at this record, so agents get it right before the linter has to tell them.

## Where it applies

Every tracked file and directory, every identifier we declare, `react-router.config.ts`, `routes.ts`, `components.json`, the lint configuration and `scripts/check-names.ts`.

## Reopen when

The exemption list grows past what fits on one screen, or a tool we want can only work with names that break the rule.
