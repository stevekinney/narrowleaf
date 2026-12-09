# 0009. Vite builds the app, Vitest runs inside workerd, and Playwright tests end to end

- Date: 2026-12-08
- Status: Accepted

## Choice

- **Vite 8** with `@cloudflare/vite-plugin` for the dev server and builds. React Router's dev tooling is a Vite plugin.
- **Vitest 5** with `@cloudflare/vitest-plugin` for unit and integration tests. Tests run inside workerd against real local Durable Objects, and `runInDurableObject` reaches inside an object to check its tables.
- **Playwright** for the steel thread and other journeys, against a fresh store per run ([0008](0008-per-worktree-local-state.md)). It uses the `dev` provider ([0007](0007-development-user.md)) to act as several people, plus one spec with Chromium's virtual authenticator for real passkeys.

## Why

None of this conflicts with Wrangler: the Vite plugin runs the Worker in workerd, and the Vitest plugin runs tests there too. Version notes as of 2026-12-08:

- Use `@cloudflare/vitest-plugin` (1.10, peer `vitest ^4.1 || ^5`), not the older `@cloudflare/vitest-pool-workers` (0.23), which still requires Vitest 4 while Vitest 5.1 is current.
- `@cloudflare/vite-plugin` 1.72 accepts Vite 6–8 and requires Wrangler 4.171 or later.
- `@react-router/dev` 8.5 requires Vite 7 or 8.

## Costs

Tests in workerd can't use Node-only test helpers unless `nodejs_compat` covers them.

## Where it applies

`vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `tests/`.

## Reopen when

The Cloudflare Vitest plugin falls behind a Vitest major we need, or a test can't run in workerd.
