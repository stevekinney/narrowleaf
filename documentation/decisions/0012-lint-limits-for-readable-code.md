# 0012. Lint holds every file and function to fixed size, complexity and escape-hatch limits

- Date: 2026-12-08
- Status: Proposed

## Choice

ESLint (flat configuration, with `typescript-eslint` type-aware rules) enforces these limits on all TypeScript and TSX. Errors fail `pnpm run lint` and CI; warnings are reported and don't fail the build.

### Size and shape

| Limit                 | Rule                           | Setting                                                                                                          |
| --------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| File length, warning  | `max-lines`                    | warn above 400, skipping blank lines and comments                                                                |
| File length, error    | `narrowleaf/max-lines-of-code` | error above 600, skipping blank lines and comments                                                               |
| Function length       | `max-lines-per-function`       | error above 80, skipping blank lines and comments; off in test files, where `describe` blocks are long by design |
| Cyclomatic complexity | `complexity`                   | error above 10                                                                                                   |
| Cognitive complexity  | `sonarjs/cognitive-complexity` | error above 15                                                                                                   |
| Nesting               | `max-depth`                    | error above 3                                                                                                    |
| Parameters            | `max-params`                   | error above 3; pass an object with named properties instead                                                      |

ESLint gives one rule one severity, so the 400 warning and the 600 error need two rules. The error is a local rule in `linting/rules/max-lines-of-code.ts`. It counts the lines that hold at least one token, so blank lines and comment-only lines don't count. Re-registering the core rule would need ESLint's `builtinRules` export, which is deprecated.

The cyclomatic and cognitive limits do different jobs. Cyclomatic complexity counts branches. Cognitive complexity charges extra for nesting, which is closer to how hard a function is to follow.

### Banned constructs

- **Nested ternaries** (`no-nested-ternary`). Use an `if`, an early return or a lookup object.
- **Barrel files.** `export * from` is banned everywhere (`no-restricted-syntax` on `ExportAllDeclaration`), and a local rule fails any module whose only statements re-export other modules. Imports point at the file that defines the thing.
- **Default exports** (`import-x/no-default-export`), except where a tool requires one: route modules, `root.tsx`, and configuration files such as `vite.config.ts`.
- **Type escape hatches.** `@typescript-eslint/no-explicit-any` and `no-non-null-assertion` are errors. `@typescript-eslint/ban-ts-comment` bans `@ts-ignore` and `@ts-nocheck`, and allows `@ts-expect-error` only with a written reason.
- **Lint escape hatches.** Every `eslint-disable` comment needs a reason (`@eslint-community/eslint-comments/require-description`), blanket disables are banned (`no-unlimited-disable`), configuration comments such as `/* eslint complexity: off */` are banned (`no-use`), and unused ones are errors (`linterOptions.reportUnusedDisableDirectives: "error"`). The rules in this record can't be disabled inline at all (`no-restricted-disable`). Changing a limit means changing this record.

### Exceptions

Exceptions live in the ESLint configuration as file globs, each with a comment pointing at the reason, never as inline comments. Generated shadcn components in the `ui` folder ([0003](0003-tailwind-and-shadcn-on-base-ui.md)) are exempt from the length, parameter and default-export rules so regenerated files merge cleanly.

## Why

Most of this code will be written by agents. An agent under pressure to make something pass will grow a function, nest another branch, cast to `any` or add a disable comment. Each of those is locally reasonable and globally how code becomes unreadable. Fixed numbers turn "this is getting hard to read" into a failing check that names the function, before review.

Making the limits impossible to disable inline matters as much as the limits. Without it, the cheapest fix for every violation is a comment.

Turned down:

- **Warnings only:** agents and people both learn to ignore warnings. Only the 400-line nudge is a warning.
- **A separate tool for complexity or length** (a script or a code-quality service): one more thing to run and configure, where ESLint already has the rules and editors already show them.

## Costs

- Some code will be split into more, smaller pieces than it strictly needs, and a few honest 90-line functions will have to be cut up.
- Type-aware linting is slower than syntax-only linting.
- Default exports from route modules and configuration files need an exception list that grows with the framework.
- Adds `typescript-eslint` (its `strictTypeChecked` set is the base), `eslint-plugin-sonarjs`, `eslint-plugin-import-x`, `eslint-plugin-unicorn`, `@eslint-community/eslint-plugin-eslint-comments`, and `jiti` so ESLint can load `eslint.config.ts`.
- TypeScript is pinned to 6.0, because `typescript-eslint` 8 supports TypeScript below 6.1 and TypeScript 7's compiler doesn't expose the API it needs. Moving to TypeScript 7 waits on `typescript-eslint`.
- An inline `/* eslint rule: off */` comment still takes effect in the file where it's written. `no-use` reports it as an error, so the commit fails, but the rule it switched off doesn't run on that file until the comment is gone.

## Where it applies

Every TypeScript and TSX file, `eslint.config.ts`, `tsconfig.json`, the local plugin in `linting/`, and CI's lint step. File-name rules are in [0011](0011-kebab-case-names-and-full-words.md).

## Reopen when

A limit fails on code that reviewers agree is already as readable as it can be, more than occasionally, or the exception globs for one rule pass a handful of entries.
