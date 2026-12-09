# 0014. Lefthook runs the name check, ESLint and Prettier before every commit

- Date: 2026-12-08
- Status: Accepted

## Choice

[Lefthook](https://lefthook.dev) manages Git hooks from `lefthook.yml` at the repository root. `pnpm install` installs the hooks through the `prepare` script (`lefthook install`), so a fresh clone or worktree gets them without a separate step.

The `pre-commit` hook runs, in order:

1. **File names:** `pnpm run lint:names`, the path check from [0011](0011-kebab-case-names-and-full-words.md), over every tracked path. It checks the whole tree rather than the staged files because a bad directory name affects every file under it, and the check takes a fraction of a second.
2. **ESLint** with the limits from [0012](0012-lint-limits-for-readable-code.md): `eslint --fix` on staged `.ts` and `.tsx` files, re-staged afterward. A problem that `--fix` can't repair blocks the commit; warnings don't.
3. **Formatting:** Prettier with its default options writes the staged files (`--ignore-unknown` skips files it can't format) and re-stages them (`stage_fixed: true`). Lefthook hides unstaged changes while the hook runs, so a partly staged file commits only its staged lines, formatted.

Package scripts: `pnpm run format` and `pnpm run format:check` for Prettier over the whole repository, `pnpm run lint` for the name check and ESLint over the whole repository, `pnpm run typecheck` for TypeScript.

The hooks are a fast first line, not the guarantee. `git commit --no-verify` skips them, so CI runs `pnpm run lint` and `pnpm run format:check` on every pull request once CI exists.

## Why

Agents commit often and don't always run the checks first. A hook catches a bad name or an unformatted file at the moment it's introduced, when the fix is one command, not in review.

Lefthook is a single Go binary configured in one YAML file, runs jobs against `{staged_files}` without a separate tool, and handles partly staged files itself.

Turned down:

- **Husky with lint-staged:** two packages and two configuration surfaces to do what Lefthook does in one.
- **Plain scripts in `.git/hooks`:** not tracked by Git, so every clone and worktree would need setting up by hand.
- **Checking formatting without fixing it:** it fails the commit for something the hook can repair itself.

## Costs

- Every commit pays for ESLint and Prettier on its staged files. Type-aware ESLint is the slow part; if commits get slow, that's the first thing to move to CI only.
- pnpm blocks Lefthook's own `postinstall`, and `pnpm-workspace.yaml` denies it explicitly (`allowBuilds: lefthook: false`), because pnpm 12 fails an install that leaves a build script undecided. The `prepare` script does the same job.
- Anyone can skip the hooks, which is why CI repeats the checks.

## Where it applies

`lefthook.yml`, `package.json` scripts, `.prettierignore`, `scripts/check-names.ts`, `linting/naming-rules.ts`, and the CI workflow when it's added.

## Reopen when

A commit regularly takes more than a few seconds in the hook, or people start reaching for `--no-verify` to get work done.
