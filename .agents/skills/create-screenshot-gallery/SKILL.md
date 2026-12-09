---
name: create-screenshot-gallery
description: Use when the owner asks to create a screenshot gallery for a Narrowleaf change, a branch, a pull request or a Linear issue (NL-123). Drives the local app with Playwright through every flow and screen the issue changes, takes annotated screenshots of what changed, and saves them with a gallery note under the current worktree’s ignored tmp/screenshots directory. Not for a video (use record-video-walkthrough) or for screenshots a test asserts on.
---

# Create screenshot gallery

Shows the owner, in pictures, what one issue's change did to the app. The output is a set of PNGs and one gallery note under `tmp/screenshots/<issue id>/` in the current worktree.

## Gotchas

- **The gallery script is scratch.** Write it under `tmp/screenshots/` in this worktree and never commit it. Don't add it to `tests/`, and don't change `playwright.config.ts` for it.
- **Use the worktree's own dev server.** Its port comes from `scripts/ports.ts` ([0008](../../../documentation/decisions/0008-per-worktree-local-state.md)), and the dev script prints the URL. Never point the script at another worktree's port or at production.
- **Sign in the way local development does.** Use the development user, or the `dev` provider's "Sign in as" for a second person ([0007](../../../documentation/decisions/0007-development-user.md)). Never use a real passkey or a real account.
- **Seed what the screen needs, through the app.** Use `pnpm run seed`, or create the data through the UI in the script. Never write to `.wrangler/state` by hand.
- **Use a fresh person for every run, and don't seed it twice.** The dev server keeps its data between runs, so signing in again as the same name and seeding again inflates counts (an Inbox of 25 became 150). Sign in as a new development name for an empty-state gallery, or seed once and reuse that person.
- **Screenshot paths are relative to the working directory, not the config.** `page.screenshot({ path: "output/x.png" })` lands in `output/` at the repository root when you run from there. Pass an absolute path.
- **Wait for hydration before you interact or shoot.** A click or a focus check before React attaches does nothing. Wait for a hydrated marker (a `data-hydrated` attribute, or the `__reactProps` key on `main`) first.
- **Annotations are removed before the next shot.** Inject them, take the screenshot, then remove them, so one shot's callouts never leak into the next.
- **Callout labels must never cover what they point at.** Don't float text beside a box: a label positioned with `right:` inside a zero-width layer is invisible, and on a phone it lands on the next control. Put a numbered badge on the box's top-left corner and write the text in a legend bar along the bottom of the viewport, one numbered line per box. Mark the whole field rather than the input when a button shares its row.
- **To show something that is gone, box the gap.** For a removed divider, outline the empty strip where it was, with 6 to 10 px of margin so the box doesn't clip the text beside it. For a pointer target, draw a small dot at the pointer position.

## 1. Work out what changed

1. **Find the issue id.** Take it from the request, else from the branch name (`git branch --show-current`, which Linear names like `…/nl-12-…`). If neither gives one, ask. Use the upper-case form, `NL-12`, as the prefix.
2. **Read the issue** with `get_issue` and `list_comments`: its user story, acceptance criteria, named Playwright spec and prototype screenshot.
3. **Read the diff** against `main`: `git fetch` then `git diff --stat origin/main...HEAD` and the route and component files it touches.
4. **List the shots.** One line each, in the order a person would meet them: the screen, the state (empty, filled, long content, error, slow, phone at 390 px), and what the callouts point at. Cover every acceptance criterion that shows on screen, plus the non-happy states the change touches. Skip screens the diff doesn't affect. Show the list to the owner before you write the script only if it has more than twelve shots.

## 2. Write and run the script

1. Make sure the dev server is running in this worktree. Start it if not, and seed it.
2. Write `tmp/screenshots/playwright.config.ts` as a standalone config, not one that extends the repository's: the repository config starts a fresh test store through its `webServer`, which wouldn't have the seeded data. It has no `webServer`, `testDir` set to its own folder, `outputDir: 'results'`, `workers: 1`, and `use.baseURL` built from the dev server port in `scripts/ports.ts`. Playwright resolves relative paths against the config file's folder, so keep every path in it relative to `tmp/screenshots/` or absolute.
3. Write `tmp/screenshots/<issue id in lower case>.spec.ts`, for example `nl-12.spec.ts`, with `@playwright/test`. One test, one `test.step` per shot. Set the viewport per shot: 1280 × 800 for desktop, 390 × 844 for phone.
4. Annotate with an overlay in the page. Before each screenshot, `page.evaluate` adds a layer with an outlined box around each changed element, a numbered badge on its corner and a legend bar at the bottom of the viewport. Position the boxes absolutely from `getBoundingClientRect()` plus `window.scrollX` and `window.scrollY`, so they stay on target in a full-page shot. Keep the legend lines to one sentence. Read the colors from the theme's CSS variables, such as `--primary` and `--warning`, so they match the app. Remove the layer right after the screenshot.
5. Save each shot straight into `tmp/screenshots/<issue id>/` with an absolute path, named `<issue id> <two-digit order> <Short title>.png`, for example `NL-12 03 Inbox after capture.png`. Keep `# ^ [ ] | : / \` out of titles, so they work as local filenames. Use `fullPage: true` only when the change is below the fold.
6. Run it: `pnpm exec playwright test --config tmp/screenshots/playwright.config.ts --reporter line`.
7. Open every PNG and look at it. Retake any shot where a callout covers what it points at or another label, the page hadn't finished loading, or the screen doesn't show the change.

## 3. Save the gallery locally

1. The verified PNGs are already in `tmp/screenshots/<issue id>/`. Leave other sessions' folders under `tmp/screenshots/` alone.
2. Write or update `tmp/screenshots/<issue id>/Screenshot gallery.md`. Link to the issue and branch or pull request. Embed each PNG using a relative Markdown image link and explain what the callouts show.
3. Verify each linked PNG exists and open the images for review. Report the gallery’s absolute path, shot count, and any acceptance criterion you could not show.
4. **Keep one gallery.** If the owner wants to annotate or comment, publish the PNGs as a private artifact page (an `index.html` and an `images/` folder, with plain file names) and delete the local `Screenshot gallery.md`, or open a PNG in CleanShot X with `open "cleanshot://open-annotate?filepath=<url-encoded absolute path>"`. Don't leave the same shots in both places.
