# The steel thread in production

Checked on 2026-12-09 by the NL-22 builder with `pnpm run check:production` and `pnpm run verify:production`. Nothing here is a box for the owner to tick.

## Production URL

https://narrowleaf.lostgradient.workers.dev

## Deploy run

- URL: https://github.com/stevekinney/narrowleaf/actions/runs/48324002188
- `headSha`: `02632aa0cedccd72b06c3f5f6f941d8d83e99ada`

It was the last `Deploy` run on `main` before this pull request was merged, and it succeeded. The smoke check below ran against it. This pull request's own post-merge deploy run is reported in the pull request comment, not here.

## Steel-thread commits

`git log --oneline --first-parent d852a2a..origin/main`

```text
02632aa Rename the application OwnerStore class to User (#39)
cfc2cbf Keep shared web fixtures in test-support (#38)
5382d66 Lower the invite code minimum to 8 characters (#36)
9fc7b2a Record approved workshop decisions (#35)
73a6eca Add a command that sets the invite code from a hidden prompt (#34)
ad44746 Remove temporary directory
9b37599 Groom lightweight Narrowleaf intake issues (#33)
9e98a31 Keep architecture decisions and readiness in the repository (#32)
9eb3b57 Document Narrowleaf issue intake
d3b4c66 Move decisions to the vault and pilot a local mark-done review (#31)
68dc170 Prove two people can't see or touch each other's tasks (NL-16) (#30)
977419d Show completed tasks on the Done page, grouped by day (NL-19) (#29)
aabb47a Mark a task done (NL-17) (#28)
09f5f00 Profile: change the display name and manage passkeys (NL-18) (#27)
d8f0d77 Show offline and session-ended banners, and keep drafts on this device (NL-21) (#26)
1c9313d Sign in with a passkey, with every sign-in state (NL-13) (#25)
530de35 Capture a task into the Inbox, with and without JavaScript (NL-15) (#24)
d931ff8 Name each passkey after the authenticator that made it (NL-20) (#23)
d436d70 Create an account with a passkey and an invite code (NL-14) (#22)
3ff8e17 Show the signed-in layout and the Inbox list (NL-6) (#21)
2baa04e Add the seed and reset-database scripts and the README's local development section (NL-10) (#20)
f8a6f21 Add the development user and "Sign in as" (NL-11) (#19)
7268300 Add sessions, the session middleware and sign-out (NL-2) (#17)
a59d920 Name the capture, banner and mark-done pieces in the steel-thread contract (#18)
8aa6b94 Add the task time labels (NL-12) (#16)
fc434ac Add the request pipeline and the error pages (NL-7) (#15)
33503c0 Add the OwnerStore and Directory objects with their first schema (NL-9) (#14)
3e201c4 Settle shared names before drafting issues, and trim the review loop (#11)
6511fbb Deploy to production on merge and to preview by hand (NL-8) (#13)
f866b5f Make the video walkthrough config work with the repository's Playwright setup
4aeded3 Add Open in CleanShot X, Show in Finder and Copy buttons to galleries
1e50fb9 Add the build-the-first-slice prompt to the collection
a7e2c66 Add screenshot gallery and video walkthrough skills
109f380 Say that issues never edit the steel-thread contract (#12)
32f0a26 Add the theme, fonts and base components (NL-4) (#8)
cd7c00b Fold every session's lessons into CLAUDE.md and AGENTS.md (#9)
1f28150 Run every check in GitHub Actions on pull requests (NL-5) (#7)
331464b Set up Vitest in workerd and Playwright (NL-3) (#6)
215785a Scaffold the pnpm workspace and the web Worker (NL-1) (#5)
```

## Smoke check

`pnpm run check:production -- https://narrowleaf.lostgradient.workers.dev`

```text
$ node scripts/check-production.ts -- https://narrowleaf.lostgradient.workers.dev
PASS 1 GET / redirects to /sign-in
PASS 2 GET /sign-in is 200 with an h1 of Sign in and only __Host- cookies
PASS 3 development routes are 404
PASS 4 GET /inbox redirects to /sign-in?return=%2Finbox
PASS 5 POST /inbox from a foreign origin is 403
PASS 6 GET /no-such-page is 404 with the not-found page
PASS 7 cf-ray a674bb2e8fe55369-PIT
7 of 7 checks passed
```

## Journey

`pnpm run verify:production -- https://narrowleaf.lostgradient.workers.dev --screenshots <directory outside the repository> --run 2`

Run 2, made against the deploy of `5382d66` (https://github.com/stevekinney/narrowleaf/actions/runs/48318244717). `main` has moved to `02632aa` since, and the journey wasn't repeated, because every journey run leaves accounts that can't be deleted. #36 changed only the local `set-invite-code` script (its minimum length), and #38 moved test fixtures into `test-support` and added decision record 0037; neither changes anything the journey exercises. #39 is different: it renamed the application's `OwnerStore` class to `User`, in code the journey does exercise. The smoke check above was taken again on the `02632aa` deploy and passed, but it is signed out and doesn't reach that code, so the signed-in journey hasn't been shown to pass on the renamed class. Run 1 failed at step 2 because of two defects in the script itself (see Findings), so this is the first complete walkthrough. The script redacts the invite code from everything it prints; `grep -c -F` for the code over this output and over this file counts 0.

```text
$ node scripts/verify-production.ts -- https://narrowleaf.lostgradient.workers.dev --screenshots /private/tmp/claude-501/s/615458672591/scratchpad/production-shots --run 2
START 2026-12-09T14:11:12.977Z 1796825472977
SIGNUP Production check one run 2: finish status 200
PASS 1 first account created, signed in at the Inbox
PASS 2 captured, reloaded and completed under Today
PASS 3 signed out and back in
PASS 4 second passkey added, first removed, signed in with it
SIGNUP Production check two run 2: finish status 200
PASS 5 second account sees an empty Inbox and Done
PASS 6 cf-ray a6749ab57f715670-PIT
PASS 7 forced colours screenshot /private/tmp/claude-501/s/615458672591/scratchpad/production-shots/forced-colours-inbox-run-2.png
ACCOUNT Production check one run 2: created
ACCOUNT Production check two run 2: created
ACCOUNTS confirmed 2, possible 0
```

## Workers Logs

Searched with `cf o11y telemetry query --body @<file>` (the issue's bearer-token call, replaced by the `cf` CLI as the 2026-12-09 comment on NL-22 says). The Ray ID is the `cf-ray` of step 6 without its `-PIT` colo suffix. The key is the bare `requestId`, as in the Ray ID search on pull request #13.

Request body (no credential in it):

```text
{"queryId":"ray-id-search","view":"events","limit":5,"timeframe":{"from":1796825472977,"to":1796825629999},"parameters":{"datasets":[],"filterCombination":"and","filters":[{"kind":"filter","key":"requestId","operation":"eq","type":"string","value":"a6749ab57f715670"},{"kind":"filter","key":"event","operation":"eq","type":"string","value":"request_finished"}]}}
```

Matching line:

```text
{"event":"request_finished","requestId":"a6749ab57f715670","method":"POST","path":"/auth/passkey/finish","status":200}
```

`result.events.count`: 1, on the second 20-second poll. The event's `source` holds the Ray ID, the path `/auth/passkey/finish` and status 200.

## Forced colours

Read from `forced-colours-inbox-run-2.png`, the full-page `/inbox` screenshot of the second account in a context with `forcedColors: "active"`, after capturing a task and pressing Tab once. The file stays outside the repository.

- The `h1` ("Inbox"): visible.
- The capture field's border: visible.
- The `Capture` button's outline: visible.
- A row's checkbox: visible.
- The focus ring after one `Tab`: visible (on the `Capture` button, a double outline).

## VoiceOver

Not run: this session can't drive VoiceOver. Computer use grants browsers read-only access (no clicks or typing), and VoiceOver needs Safari or Chrome under control, so there was no path to step through a page with the screen reader running.

No predecessor issue has VoiceOver notes either: a search of `documentation/` and the merged pull requests found none, beyond the requirement in [0024](decisions/0024-accessibility-target-and-checks.md).

| Screen                          | VoiceOver                    | Forced colours |
| ------------------------------- | ---------------------------- | -------------- |
| `/sign-in`                      | Not run: no path to drive it | Pending        |
| `/create-account`               | Not run: no path to drive it | Pending        |
| `/inbox` (To do)                | Not run: no path to drive it | Checked above  |
| `/inbox/done`                   | Not run: no path to drive it | Pending        |
| `/profile`                      | Not run: no path to drive it | Pending        |
| Error screens from predecessors | Not run: no path to drive it | Pending        |

Release verification stays open until someone records the VoiceOver observations and the pending forced-colours checks. No extra account was created for them.

## Findings

- **Run 1 failed at step 2, and the failure was in the script.** The first run (`--run 1`, account `Production check one`) printed `FAIL 2 captured, reloaded and completed` with `expect(locator).toHaveCount(expected) failed`, `Expected: 1`, `Received: 0`, `Timeout: 5000ms` for the Inbox row after the reload. Two script defects explain it. `expect.configure` returns a new `expect` and the script ignored the return value, so the 20-second timeout never applied. And the capture step waited only for the checkbox, not for `Captured just now`, so the reload could cut off the capture request while it was in flight. Both were fixed (the script now uses the configured `expect` and waits for `Captured just now`) and run 2 passed every step. Run 1 isn't evidence of a product defect on its own.
- **Run 1's capture request, from Workers Logs** (`cf o11y telemetry query`, every event in run 1's window, 1796825372000 to 1796825470000 ms). The request log shows `POST /inbox.data` finishing with status 500 at 1796825375176, 21 ms after the reload's `GET /inbox` (status 200) finished, and the OwnerStore call that follows the 500 line is 9 ms later. That fits the reload overlapping the capture request: the list was read before the capture ran, and the capture's response was a 500, most likely because the browser dropped the connection. The logs don't say whether the task was stored: the log lines carry no error text, and run 1 made no later request that would list the Inbox. That `Production check one` may hold an open `Organize a meetup`, and that a cancelled capture is logged as a 500, are both unresolved. Run 2, which waited for the server to store the task before reloading, saw the task stored and listed.
- Step 4 needed no fallback: authenticator B created the second credential while A was silent, with no `InvalidStateError`.
- Both sign-up finishes answered 200.
- `verify-production.ts` is 579 lines of code, which trips the 400-line `max-lines` warning (the error limit is 600). The issue's file list allows no second file.

## Couldn't verify

- The account's `workers.dev` subdomain through `cf`: no `cf` command that reads it turned up in `cf cli search`. The URL is the one the deploy issue verified, and every check above answered from that host.
- The signed-in journey on the deploy of `02632aa`, after #39 renamed `OwnerStore` to `User`. Run 2 ran on the deploy of `5382d66`.
- VoiceOver, on every screen, and forced colours on every screen but the Inbox (see above).

## Accounts left in production

Pre-merge runs only. The post-merge receipt on the pull request records the final run and the cumulative counts. Nothing was deleted.

| Run | Account                      | Outcome   | Tasks it holds                                                      |
| --- | ---------------------------- | --------- | ------------------------------------------------------------------- |
| 1   | `Production check one`       | confirmed | `Organize a meetup`, open, if the capture was stored (see Findings) |
| 2   | `Production check one run 2` | confirmed | `Organize a meetup`, completed                                      |
| 2   | `Production check two run 2` | confirmed | `Forced colours check`, open                                        |

Pre-merge subtotal: 3 accounts confirmed, 0 possible.
