# Narrowleaf

## Development

Run `pnpm exec playwright install chromium` once. It downloads the browser Playwright uses.

- `pnpm run test` runs Vitest: the scripts in Node and the Worker inside workerd.
- `pnpm run test:end-to-end` runs Playwright against its own dev server and a fresh state directory.

## Local development

1. Copy the example variables: `cp applications/web/.dev.vars.example applications/web/.dev.vars`
2. Start the dev server with `pnpm run dev`. It prints the URL, and you're signed in as `dev-alex` without a session.
3. Add sample tasks with `pnpm run seed`. It adds 25 to that person's Inbox, and 25 more each time you run it.
4. Delete the local data with `pnpm run database:reset`. Stop the dev server first.
5. Open `/sign-in/development` to sign in as any name, so you can test with more than one person. Signing out pauses signing in as the development user until the next sign-in.
