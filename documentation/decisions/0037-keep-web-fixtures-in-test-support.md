# 0037. Shared web fixtures live in test-support

- Date: 2026-12-09
- Status: Accepted

## Choice

Keep shared web test helpers and fixture data under `applications/web/test-support/`. The sample task titles and their own test live there. Tests for application code still sit beside the code they exercise, so the seed route's integration test stays beside the route.

The development seed route can use the same fixture as the tests. It checks `import.meta.env.DEV` before it calls the store. Both handlers return 404 in production.

## Why

When sample tasks sit in `application/library/`, the path makes them look like product data. The `test-support/` directory makes their purpose visible and gives local development and tests one set of titles to share.

## Costs

The seed route imports across the directory boundary. The production check belongs in the route because moving a file alone does not change what the build includes.

## Where it applies

Shared web test helpers and fixtures, including the sample Inbox data used by `pnpm run seed` and the end-to-end tests. This follows the test and workspace layout in decisions [0022](0022-tests-with-every-change.md) and [0023](0023-pnpm-workspace.md). Local seeding follows [0008](0008-per-worktree-local-state.md).

## Reopen when

A second workspace needs the same fixtures, or the production build starts including the sample titles.
