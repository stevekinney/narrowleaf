# Narrowleaf

## Development

Run `pnpm exec playwright install chromium` once. It downloads the browser Playwright uses.

- `pnpm run test` runs Vitest: the scripts in Node and the Worker inside workerd.
- `pnpm run test:end-to-end` runs Playwright against its own dev server and a fresh state directory.
