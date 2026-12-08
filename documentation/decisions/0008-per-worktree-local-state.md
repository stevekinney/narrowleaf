# 0008. Every worktree has its own local data, ports and test state

- Date: 2026-12-08
- Status: Accepted

## Choice

- **Data stays in the checkout.** Local Durable Object storage lives under `.wrangler/` inside the checkout, so each worktree has its own. Nothing points persistence at a shared absolute path.
- **Three stores per worktree:**
  - the dev server's `.wrangler/state`, kept between runs; `pnpm run database:reset` refuses while the dev server's port is in use, then deletes it; `pnpm run seed` adds sample tasks by posting to a development-only `/development/seed` route on the running dev server, which has the same guards as the `dev` provider ([0007](0007-development-user.md));
  - a fresh `.wrangler/e2e-<run id>` for each Playwright run, deleted afterwards;
  - isolated per-test-file storage for Vitest, from the Cloudflare Vitest plugin.
- **Ports are derived.** `scripts/ports.ts` hashes the worktree's path into a dev server port (5200–5899) and a debugger port. `vite.config.ts`, `playwright.config.ts` and the dev scripts import it. The dev server uses `strictPort`, so a collision fails loudly.
- **Scratch files stay local.** `tmp/` at the repository root is ignored by Git for per-worktree notes and checklists.

## Why

Several worktrees run at once, often with an agent in each. One worktree's dev data or test run must never change another's results, and two dev servers can't share a port.

## Costs

Ports aren't memorable; the dev script prints the URL.

## Where it applies

`vite.config.ts`, `playwright.config.ts`, `vitest.config.ts`, `scripts/ports.ts`, `.gitignore`.

## Reopen when

A test result changes depending on what another worktree is doing.
