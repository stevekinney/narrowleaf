# 0023. The repository is a pnpm 12 workspace with one application and a few source-only packages

- Date: 2026-12-08
- Status: Accepted
- Supersedes: [0020](0020-source-layout.md). Builds on [0021](0021-pnpm-with-pinned-dependencies.md).

## Choice

**Package manager.** pnpm 12, as [0021](0021-pnpm-with-pinned-dependencies.md) already decided: exact pins, a committed `pnpm-lock.yaml`, and `"packageManager": "pnpm@12.26.0"`. One correction to 0021: pnpm 11 removed `onlyBuiltDependencies`, so allowed install scripts are listed under `allowBuilds` in `pnpm-workspace.yaml`, not in `package.json`.

**Layout.**

```text
applications/
  web/            the one deployable Worker
    application/  React Router source (appDirectory: "application"): root, routes, middleware
    workers/      the Worker entry, which re-exports the Durable Object classes
packages/
  domain/         pure task rules and types, no Cloudflare APIs
  storage/        the OwnerStore and Directory Durable Object classes and their migrations
  components/     shadcn components on Base UI, and Narrowleaf's own composed components
scripts/          port derivation, the name check, seeding
tests/            Playwright specs; Vitest files sit next to the code they test
documentation/
tmp/
```

This keeps what [0020](0020-source-layout.md) decided about names and the split between rendering and data: `application/` for React Router, Worker code apart from it, Playwright specs in `tests/`. What changes is that the Durable Object classes and the pure task rules move into their own packages.

**What may import what.** Each package declares its workspace dependencies with `workspace:*`, and pnpm's strict `node_modules` makes anything undeclared fail to resolve.

- `web` may import all three packages.
- `storage` and `components` may import `domain`.
- `domain` imports nothing from the workspace and no Cloudflare types.
- `storage` and `components` never import each other.

**Source-only packages.** Packages have no build step. Each exposes explicit subpath exports pointing at TypeScript source, for example `"./normalize-title": "./source/normalize-title.ts"`, never one index file ([0012](0012-lint-limits-for-readable-code.md) bans barrels). Vite and the Cloudflare Vitest plugin compile them as part of the application. The Worker entry in `applications/web` re-exports the Durable Object classes from `@narrowleaf/storage`, because Wrangler requires them to be exported from the main module.

**Shared versions.** Every third-party version used by more than one package lives once in the `catalog` in `pnpm-workspace.yaml`, as an exact pin, and packages refer to it with `catalog:`. Install scripts are blocked by default; `allowBuilds` in `pnpm-workspace.yaml` lists the ones we allow, such as esbuild, workerd and lefthook.

**Shared store across worktrees.** `virtualStoreType: global` is turned on, so each worktree's `node_modules` is symlinks into one shared virtual store. pnpm marks this experimental. Before relying on it, confirm that all of these work with it on:

- the dev server;
- Vitest inside workerd;
- Playwright;
- `react-router build`;
- `wrangler deploy`.

If any fails, remove the setting and reinstall. The regular store still shares downloads between worktrees. CI doesn't use the global virtual store either way.

**Shared tooling stays at the root:** ESLint, Prettier, Lefthook, `tsconfig.base.json`, the Vitest projects configuration and the Playwright configuration. It becomes packages only if a second application needs different settings.

## Why

- **Boundaries for parallel agents.** Several worktrees and agents work at once. Package boundaries that pnpm enforces at install time stop a route from reaching into storage internals, or a component from calling a Durable Object, without anyone remembering a lint rule.
- **Cheap worktrees.** The shared store makes a new worktree's install mostly symlinks.
- **One place for versions.** Catalogs mean React, React Router, Vite and Vitest versions can't drift between packages.

Turned down:

- **Bun:** fast, but has no catalogs and isolates dependencies less strictly.
- **One package with folders:** less setup, but the boundaries would rest on lint rules alone.
- **A finer split now** (separate authentication, MCP tools and tooling-configuration packages): more configuration than one Worker needs this month.

## Costs

- A `package.json` and subpath exports per package.
- Type-checking runs per package.
- Developers need pnpm 12. The installed 10.30 has to be upgraded, for example with Corepack.
- If the global virtual store breaks a tool, installs in each worktree get slower.

## Where it applies

The root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, every workspace package's `package.json`, the Worker entry, CI install steps, and and the source layout that records 0002, 0003, 0006, 0011 and 0020 refer to.

## Reopen when

- A second deployable appears, such as a separate email or OAuth Worker. Add `applications/<name>`; this record still holds.
- A package boundary forces code into the wrong place more than once. Merge or split packages in a new record.
- The global virtual store breaks a tool and can't be fixed. Turn it off and note it here.
