---
name: record-video-walkthrough
description: Use when the owner asks to record a video walkthrough for a Narrowleaf change, a branch, a pull request or a Linear issue (NL-123). Runs the issue's Playwright specs slowed down with video and on-screen step captions, and saves the WebM videos and a note under the current worktree’s ignored tmp/recordings directory. Not for still images (use create-screenshot-gallery).
---

# Record video walkthrough

Shows the owner the issue's Playwright specs running, slowly enough to follow, with each `test.step` captioned on screen. The output is one WebM per test and one note under `tmp/recordings/<issue id>/` in the current worktree.

## Gotchas

- **Record the real specs; don't write new ones.** The video proves the tests the pull request ships. If the issue's spec doesn't exist yet, stop and say so. Don't record a stand-in.
- **Override in `tmp/`, never in the repository config.** Recording settings go in `tmp/recordings/playwright.config.ts`, which imports `playwright.config.ts` and overrides only what's listed below. Never commit it, and never change the repository config or a spec to suit the video.
- **Check the installed Playwright before you rely on captions.** Step captions come from the `video.show` option of `@playwright/test`. Confirm the repository's version has it: `grep -n "show?:" node_modules/playwright/types/test.d.ts`. If it's missing, record without captions and put each step's title and start time in the note instead.
- **Paths in a config resolve from the config's own folder.** A config in `tmp/recordings/` that inherits `testDir: "tests"` looks under `tmp/`, its `globalSetup` and `globalTeardown` modules aren't found, and its `webServer` starts there too. Override every relative path the repository config sets (today `testDir`, `globalSetup`, `globalTeardown`) and `webServer.cwd` as absolute paths from the repository root (`git rev-parse --show-toplevel`). Read `playwright.config.ts` first, since it may have gained more.
- **Projects set the viewport.** The repository config has a `desktop` project at 1280 × 800 and a `phone` project at 390 × 844, and a project's `use` wins over the top-level one. Record with `--project desktop`, and add `--project phone` when the issue changes the phone layout. Don't override `use.viewport`.
- **A failing spec is a finding, not a video.** If a spec fails, report the failure and its output to the owner. Don't file a video of a failing run unless they ask for one.

## 1. Find the specs

1. **Find the issue id.** Take it from the request, else from the branch name (`git branch --show-current`, which Linear names like `…/nl-12-…`). If neither gives one, ask. Use the upper-case form, `NL-12`, as the prefix.
2. **Read the issue** with `get_issue` and `list_comments`. Its Playwright spec is named there ([definition of ready](../../../documentation/definition-of-ready.md)).
3. **Add any other spec the change touches:** `git fetch`, then `git diff --name-only origin/main...HEAD -- tests/`. List the spec files and the tests in each, and tell the owner which you'll record.

## 2. Record

1. Write `tmp/recordings/playwright.config.ts`. It imports the repository config and overrides only these:
   - `testDir`, `globalSetup`, `globalTeardown` and `webServer.cwd`, made absolute from the repository root, with the same values the repository config means
   - `outputDir`: the absolute path of `tmp/recordings/results`, so recordings stay out of `test-results/`
   - `workers: 1` and `retries: 0`
   - `use.video`: `{ mode: 'on', show: { actions: { duration: 800 }, test: { level: 'step', position: 'top-left' } } }`
   - `projects`: the repository's projects, each with `use.video` set to the same value plus a `size` equal to that project's viewport. Without a size, Playwright scales the recording down to fit 800 × 800, and the captions blur
   - `use.launchOptions.slowMo: 400`, raised if a step still flashes past
   - a per-test `timeout` scaled up to allow for the slowMo

   Keep everything else from the repository config, including its `webServer`, so the run gets its own fresh store and port as usual ([0008](../../../documentation/decisions/0008-per-worktree-local-state.md)).

2. Run it: `pnpm exec playwright test <spec files> --config tmp/recordings/playwright.config.ts --reporter line --project desktop`, adding `--project phone` when the issue changes the phone layout.
3. Each test leaves a `video.webm` in its own folder under `results/`, plus `video-1.webm` and so on for each extra page it opened. Use `video.webm` unless the journey happens on the extra page. Rename each copy as `<issue id> Walkthrough <two-digit order> <Test title>.webm`, for example `NL-12 Walkthrough 01 Capture a task into the Inbox.webm`, ordered as the journey runs. A phone recording adds `phone` after the title: `NL-12 Walkthrough 02 Capture a task into the Inbox phone.webm`. Keep `# ^ [ ] | : / \` out of the title, so they work as local filenames.
4. When the owner wants MP4 files (WebM won't open in many players and chat tools), convert each copy next to its WebM: `ffmpeg -v error -y -i "$f" -c:v libx264 -pix_fmt yuv420p -crf 20 -preset medium -movflags +faststart -an "${f%.webm}.mp4"`. Check each with `ffprobe` for the codec, size and length.
5. Watch the start and end of each video, or pull a few frames with `ffmpeg` if it's installed, and check the captions are readable and nothing was cut off.

## 3. Save the walkthrough locally

1. Copy the verified recordings into `tmp/recordings/<issue id>/`.
2. Write or update `tmp/recordings/<issue id>/Video walkthrough.md`. Link to the issue and branch or pull request, list the specs, and give each video a relative Markdown link, its test title and its length.
3. Verify each linked WebM exists. Report the walkthrough’s absolute path, each video’s length, and any test that failed or could not be recorded.
