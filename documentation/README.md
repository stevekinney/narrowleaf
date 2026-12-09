# Narrowleaf documentation

Narrowleaf is a personal Getting Things Done application. You capture whatever has your attention into one Inbox, clarify what each thing means, and focus on what you can do now. It runs on Cloudflare Workers.

## What lives here

- [`decisions/`](decisions/README.md): architecture decision records. Read the index before you plan or scope new work. Each record states one choice, why it was made, and what would reopen it.
- [`definition-of-ready.md`](definition-of-ready.md): when a Linear issue or project is ready to work on, and how to check it is still true at pickup.
- [`linear-templates.md`](linear-templates.md): the issue and project templates to paste into Linear.
- [`prompts/`](prompts/README.md): generalized versions of the prompts that set this project up, in the order they ran.

Scratch notes, checklists and half-formed ideas go in `tmp/` at the repository root, not here. That folder is ignored by Git, so each worktree keeps its own.

## Mark-done review pilot

From the code worktree, run the desktop Playwright test for the HTTP 500 failure and recovery, then render the local review page. The renderer uses `ffmpeg` to find each annotated state in the recording and generate its jump point.

```sh
corepack pnpm exec playwright test --config scripts/mark-done-review.config.ts
node scripts/render-mark-done-review.ts
```

Open the printed path, `tmp/screenshots/NL-17/index.html`. Use a chapter button or enter a timestamp to jump to an exact point. The annotated PNGs are next to it and the recording is in `tmp/recordings/NL-17/walkthrough.webm`. Keep both ignored directories in the worktree so the relative media links resolve.
