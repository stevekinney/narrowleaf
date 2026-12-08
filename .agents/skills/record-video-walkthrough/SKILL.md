---
name: record-video-walkthrough
description: Use when the owner asks to record a video walkthrough for a Narrowleaf change, a branch, a pull request or a Linear issue (NL-123). Runs the issue's Playwright specs slowed down with video and on-screen step captions, and files the WebM videos with a note in the vault's Screenshots folder, prefixed with the issue id. Not for still images (use create-screenshot-gallery).
---

# Record video walkthrough

Shows the owner the issue's Playwright specs running, slowly enough to follow, with each `test.step` captioned on screen. The output is one WebM per test and one note in the vault's `Screenshots/` folder, all named with the issue id first.

Read the `obsidian-vault` skill before writing to the vault. Its frontmatter, index and CLI rules apply here.

## Gotchas

- **Record the real specs; don't write new ones.** The video proves the tests the pull request ships. If the issue's spec doesn't exist yet, stop and say so. Don't record a stand-in.
- **Override in `tmp/`, never in the repository config.** Recording settings go in `tmp/video-walkthrough/playwright.config.ts`, which imports `playwright.config.ts` and overrides only what's listed below. Never commit it, and never change the repository config or a spec to suit the video.
- **Check the installed Playwright before you rely on captions.** Step captions come from the `video.show` option of `@playwright/test`. Confirm the repository's version has it: `grep -n "show?:" node_modules/playwright/types/test.d.ts`. If it's missing, record without captions and put each step's title and start time in the note instead.
- **Paths in a config resolve from the config's own folder.** A config in `tmp/video-walkthrough/` that inherits `testDir: "tests"` looks under `tmp/`, its `globalSetup` and `globalTeardown` modules aren't found, and its `webServer` starts there too. Override every relative path the repository config sets (today `testDir`, `globalSetup`, `globalTeardown`) and `webServer.cwd` as absolute paths from the repository root (`git rev-parse --show-toplevel`). Read `playwright.config.ts` first, since it may have gained more.
- **Projects set the viewport.** The repository config has a `desktop` project at 1280 × 800 and a `phone` project at 390 × 844, and a project's `use` wins over the top-level one. Record with `--project desktop`, and add `--project phone` when the issue changes the phone layout. Don't override `use.viewport`.
- **A failing spec is a finding, not a video.** If a spec fails, report the failure and its output to the owner. Don't file a video of a failing run unless they ask for one.
- **Videos go in with file tools; replacements and deletions go through the CLI.** Removing a stale video from an earlier run is a delete, so use `obsidian delete` as the vault skill says.

## 1. Find the specs

1. **Find the issue id.** Take it from the request, else from the branch name (`git branch --show-current`, which Linear names like `…/nl-12-…`). If neither gives one, ask. Use the upper-case form, `NL-12`, as the prefix.
2. **Read the issue** with `get_issue` and `list_comments`. Its Playwright spec is named there ([definition of ready](../../../documentation/definition-of-ready.md)).
3. **Add any other spec the change touches:** `git fetch`, then `git diff --name-only origin/main...HEAD -- tests/`. List the spec files and the tests in each, and tell the owner which you'll record.

## 2. Record

1. Write `tmp/video-walkthrough/playwright.config.ts`. It imports the repository config and overrides only these:
   - `testDir`, `globalSetup`, `globalTeardown` and `webServer.cwd`, made absolute from the repository root, with the same values the repository config means
   - `outputDir`: the absolute path of `tmp/video-walkthrough/results`, so recordings stay out of `test-results/`
   - `workers: 1` and `retries: 0`
   - `use.video`: `{ mode: 'on', show: { actions: { duration: 800 }, test: { level: 'step', position: 'top-left' } } }`
   - `projects`: the repository's projects, each with `use.video` set to the same value plus a `size` equal to that project's viewport. Without a size, Playwright scales the recording down to fit 800 × 800, and the captions blur
   - `use.launchOptions.slowMo: 400`, raised if a step still flashes past
   - a per-test `timeout` scaled up to allow for the slowMo

   Keep everything else from the repository config, including its `webServer`, so the run gets its own fresh store and port as usual ([0008](../../../documentation/decisions/0008-per-worktree-local-state.md)).

2. Run it: `pnpm exec playwright test <spec files> --config tmp/video-walkthrough/playwright.config.ts --reporter line --project desktop`, adding `--project phone` when the issue changes the phone layout.
3. Each test leaves a `video.webm` in its own folder under `results/`, plus `video-1.webm` and so on for each extra page it opened. Use `video.webm` unless the journey happens on the extra page. Rename each copy as `<issue id> Walkthrough <two-digit order> <Test title>.webm`, for example `NL-12 Walkthrough 01 Capture a task into the Inbox.webm`, ordered as the journey runs. A phone recording adds `phone` after the title: `NL-12 Walkthrough 02 Capture a task into the Inbox phone.webm`. Keep `# ^ [ ] | : / \` out of the title, because the names become wikilinks.
4. Watch the start and end of each video, or pull a few frames with `ffmpeg` if it's installed, and check the captions are readable and nothing was cut off.

## 3. File it in the vault

1. Check the vault as the vault skill says (`vault info=path`). If `Screenshots/` has no `+index.md`, create it with `type: index` and the description "Annotated screenshots and walkthrough videos of each issue's change.", then rebuild the root index.
2. If an earlier run left `<issue id> Walkthrough …webm` files that this run doesn't replace, delete them with `obsidian delete`.
3. Copy the videos into `Screenshots/`.
4. Write or update the note `Screenshots/<issue id> Video walkthrough.md` with `type: reference` and a description like "Videos of NL-12's Playwright specs running: capture into the Inbox." The body has a link to the issue, the branch or pull request, the spec files, and then, per video, a `##` heading with the test title, the embed `![[NL-12 Walkthrough 01 Capture a task into the Inbox.webm]]` and its length. If `NL-12 Screenshot gallery` exists, link it.
5. Rebuild the `Screenshots` index.
6. Report the note's path, each video and its length, and any test that failed or wasn't recorded.
