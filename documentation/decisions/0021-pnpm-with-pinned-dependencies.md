# 0021. pnpm installs dependencies, and every version is pinned exactly

- Date: 2026-12-08
- Status: Accepted

## Choice

- **pnpm 12** is the package manager, set up as a workspace by [0023](0023-pnpm-workspace.md). `package.json` names the exact pnpm version in its `packageManager` field, so Corepack runs that version, and `pnpm-lock.yaml` is committed. There is no `package-lock.json`.
- **Exact versions.** Every dependency in `package.json` is an exact version, with no `^`, `~` or ranges. `savePrefix: ""` in `pnpm-workspace.yaml` makes `pnpm add` write exact versions. Versions shared by several packages live once in the workspace catalog ([0023](0023-pnpm-workspace.md)).
- **CI installs from the lockfile** with `pnpm install --frozen-lockfile`, so it fails instead of resolving something new.
- **Install scripts are allowed one by one.** pnpm runs a dependency's install scripts only when `allowBuilds` in `pnpm-workspace.yaml` allows it, and pnpm 12 fails an install that leaves one undecided. Allow a package only when it needs its scripts to work, such as `workerd` or `esbuild`; deny the rest explicitly, as Lefthook is.
- **Scripts run through pnpm:** `pnpm run lint`, `pnpm run format`, `pnpm exec` instead of `npx`.

## Why

pnpm's strict `node_modules` fails when code imports a package it doesn't declare, which catches missing dependencies that npm's flat layout hides. Exact pins mean an upgrade only happens when someone changes a version on purpose, in a reviewed change, rather than when a lockfile happens to be regenerated.

Turned down:

- **npm:** the first scaffold used it, but its flat layout hides undeclared dependencies. Switching surfaced one at once: the lint rules imported `estree` types that nothing declared.
- **Bun:** the steel-thread prompt named it; pnpm on Node was chosen instead.

## Costs

- Cloudflare's and React Router's documentation show npm commands, so they need translating.
- Dependency updates are manual: someone bumps each version on purpose.
- The packages allowed to run install scripts have to be kept in a list.

## Where it applies

`package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `lefthook.yml`, CI's install step, and any command in documentation.

## Reopen when

A tool we need doesn't work under pnpm's strict layout without hoisting everything, or pinned versions keep a security fix waiting for longer than a day.
