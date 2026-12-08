---
name: create-screenshot-gallery
description: Use when the owner asks to create a screenshot gallery for a Narrowleaf change, a branch, a pull request or a Linear issue (NL-123). Drives the local app with Playwright through every flow and screen the issue changes, takes annotated screenshots of what changed, and files them with a gallery note in the vault's Screenshots folder, prefixed with the issue id. Not for a video (use record-video-walkthrough) or for screenshots a test asserts on.
---

# Create screenshot gallery

Shows the owner, in pictures, what one issue's change did to the app. The output is a set of PNGs and one gallery note in the vault's `Screenshots/` folder, all named with the issue id first.

Read the `obsidian-vault` skill before writing to the vault. Its frontmatter, index and CLI rules apply here.

## Gotchas

- **The gallery script is scratch.** Write it under `tmp/screenshot-gallery/` in this worktree and never commit it. Don't add it to `tests/`, and don't change `playwright.config.ts` for it.
- **Use the worktree's own dev server.** Its port comes from `scripts/ports.ts` ([0008](../../../documentation/decisions/0008-per-worktree-local-state.md)), and the dev script prints the URL. Never point the script at another worktree's port or at production.
- **Sign in the way local development does.** Use the development user, or the `dev` provider's "Sign in as" for a second person ([0007](../../../documentation/decisions/0007-development-user.md)). Never use a real passkey or a real account.
- **Seed what the screen needs, through the app.** Use `pnpm run seed`, or create the data through the UI in the script. Never write to `.wrangler/state` by hand.
- **Annotations are removed before the next shot.** Inject them, take the screenshot, then remove them, so one shot's callouts never leak into the next.
- **The gallery note needs the `narrowleaf-screenshots` plugin.** Each shot is a `screenshot` code block, which the plugin draws as the image with Open in CleanShot X, Show in Finder and Copy image buttons. Its source is in `obsidian-plugin/` here, and `scripts/install-plugin.sh` copies it into the vault. The plugin only loads with Obsidian's restricted mode off. If `obsidian vault=Narrowleaf plugins:restrict` prints `on`, ask the owner before turning it off. It's a security setting, and the note still works without the plugin, as a file name in a code block.
- **Callout labels must never cover what they point at.** Put a label to the right of its box when there's room, else to the left, else on the box's top edge. Put it under the box when the space beside it is taken by another box or by a control, such as an error line under a field. Mark the whole field rather than the input when a button shares its row.
- **Images go in with file tools; replacements and deletions go through the CLI.** Copying a new PNG into the vault is fine. Removing a stale one from an earlier run is a delete, so use `obsidian delete` as the vault skill says.

## 1. Work out what changed

1. **Find the issue id.** Take it from the request, else from the branch name (`git branch --show-current`, which Linear names like `…/nl-12-…`). If neither gives one, ask. Use the upper-case form, `NL-12`, as the prefix.
2. **Read the issue** with `get_issue` and `list_comments`: its user story, acceptance criteria, named Playwright spec and prototype screenshot.
3. **Read the diff** against `main`: `git fetch` then `git diff --stat origin/main...HEAD` and the route and component files it touches.
4. **List the shots.** One line each, in the order a person would meet them: the screen, the state (empty, filled, long content, error, slow, phone at 390 px), and what the callouts point at. Cover every acceptance criterion that shows on screen, plus the non-happy states the change touches. Skip screens the diff doesn't affect. Show the list to the owner before you write the script only if it has more than twelve shots.

## 2. Write and run the script

1. Make sure the dev server is running in this worktree. Start it if not, and seed it.
2. Write `tmp/screenshot-gallery/playwright.config.ts` as a standalone config, not one that extends the repository's: the repository config starts a fresh test store through its `webServer`, which wouldn't have the seeded data. It has no `webServer`, `testDir` set to its own folder, `outputDir: 'results'`, `workers: 1`, and `use.baseURL` built from the dev server port in `scripts/ports.ts`. Playwright resolves relative paths against the config file's folder, so keep every path in it relative to `tmp/screenshot-gallery/` or absolute.
3. Write `tmp/screenshot-gallery/<issue id in lower case>.spec.ts`, for example `nl-12.spec.ts`, with `@playwright/test`. One test, one `test.step` per shot. Set the viewport per shot: 1280 × 800 for desktop, 390 × 844 for phone.
4. Annotate with an overlay in the page. Before each screenshot, `page.evaluate` adds a layer with an outlined box around each changed element and a numbered label beside it. Position the boxes absolutely from `getBoundingClientRect()` plus `window.scrollX` and `window.scrollY`, so they stay on target in a full-page shot. Keep the labels to a few words. Read the colors from the theme's CSS variables, such as `--primary` and `--warning`, so they match the app. Remove the layer right after the screenshot.
5. Save each shot as `output/<issue id> <two-digit order> <Short title>.png`, for example `NL-12 03 Inbox after capture.png`. Keep `# ^ [ ] | : / \` out of titles, because the names become wikilinks. Use `fullPage: true` only when the change is below the fold.
6. Run it: `pnpm exec playwright test --config tmp/screenshot-gallery/playwright.config.ts --reporter line`.
7. Open every PNG and look at it. Retake any shot where a callout covers what it points at or another label, the page hadn't finished loading, or the screen doesn't show the change.

## 3. File it in the vault

1. Check the vault as the vault skill says (`vault info=path`). Then run `.agents/skills/create-screenshot-gallery/scripts/install-plugin.sh Narrowleaf`, which installs or refreshes the plugin and reloads it.
2. If `Screenshots/` has no `+index.md`, create it with `type: index` and the description "Annotated screenshots and walkthrough videos of each issue's change.", then rebuild the root index.
3. If an earlier run left `<issue id> …png` files that this run doesn't replace, delete them with `obsidian delete`.
4. Copy the PNGs from `tmp/screenshot-gallery/output/` into `Screenshots/`.
5. Write or update the note `Screenshots/<issue id> Screenshot gallery.md` with `type: reference` and a description like "Annotated screenshots of NL-12's change: capture into the Inbox." The body has a link to the issue, the branch or pull request, and then, per shot, a `##` heading, a `screenshot` code block holding the file name, and one sentence on what the numbered callouts show:

   ````markdown
   ## 03 Inbox after capture

   ```screenshot
   NL-12 03 Inbox after capture.png
   ```

   (1) The new task is at the top. (2) The status line confirms it.
   ````

   If `NL-12 Video walkthrough` exists, link it.

6. Open the note (`obsidian vault=Narrowleaf open path=…`) and check with `eval` that every block rendered a `.narrowleaf-screenshot` and none shows `.narrowleaf-screenshot-missing`.
7. Rebuild the `Screenshots` index.
8. Report the note's path, the number of shots, and any acceptance criterion you couldn't show and why.
