# 0020. Source lives in `application/` and `workers/`, beside `scripts/`, `tests/` and `documentation/`

- Date: 2026-12-08
- Status: Superseded by [0023](0023-pnpm-workspace.md)

## Choice

| Folder           | Holds                                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `application/`   | The React Router app: `root.tsx`, `routes.ts`, route modules, components (`components/ui` for shadcn), library code, the stylesheet |
| `workers/`       | The Worker entry and the Durable Object classes (`OwnerStore`, `Directory`) with their migrations                                   |
| `scripts/`       | Development scripts: port derivation, the name check, seeding                                                                       |
| `tests/`         | Playwright specs. Vitest files sit next to the code they test                                                                       |
| `documentation/` | Decision records, and anything a later session needs                                                                                |
| `tmp/`           | Scratch space, ignored by Git ([0008](0008-per-worktree-local-state.md))                                                            |

React Router's source folder is set with `appDirectory: "application"` in `react-router.config.ts`, and the `components.json` aliases point into `application/`. Every path inside these folders follows [0011](0011-kebab-case-names-and-full-words.md).

## Why

React Router's default `app/` breaks the full-words rule. Keeping the Durable Objects in `workers/`, apart from the React code, keeps the object that owns a person's data from importing UI code, and gives the MCP handler ([0010](0010-design-for-a-remote-mcp-server.md)) an obvious home next to the Worker entry.

Turned down:

- **Everything under `application/`:** one source root, but it blurs the line between rendering and the data each object owns.
- **React Router's `app/`:** breaks [0011](0011-kebab-case-names-and-full-words.md).

## Costs

- React Router and shadcn examples say `app/`, so copied snippets need their paths changed.
- Some names in older records still break [0011](0011-kebab-case-names-and-full-words.md) and need renaming before they're built: `workers/app.ts` in 0002 and 0010, `lib`, `auth` and `dev.server.ts` in 0005 and 0007.

## Where it applies

The repository root, `react-router.config.ts`, `components.json`, `tsconfig.json` paths, and every new file.

## Reopen when

A new top-level folder seems needed, or a file doesn't clearly belong in one of these.
