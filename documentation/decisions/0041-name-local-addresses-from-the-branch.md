# 0041. Worktrunk, Portless and Pueue compose the local worktree lifecycle, and the branch names the address

- Date: 2026-12-09
- Status: Accepted

Supersedes [0038](0038-compose-the-local-worktree-lifecycle.md). The tool choice is the same; the address is now named from the branch, and Playwright uses it.

## Choice

Worktrunk sets up and removes the checkouts it owns. Portless gives a running checkout a named HTTPS origin. Pueue runs the Portless-wrapped dev command on request and owns the task status and logs. The Claude Code plugin reads that state and offers checkout-scoped controls from its Local tab. Its other tabs read evidence from Linear, GitHub and Cloudflare.

- **The branch names the address.** The hostname is `<slug>.narrowleaf.localhost`. The slug is the checked-out branch, lowercased, with each run of characters outside `a-z` and `0-9` turned into one `-` and the ends trimmed. `steve/move-seed-fixtures` becomes `steve-move-seed-fixtures`.
- **Edge cases.** A detached HEAD uses the checkout folder's name as the slug. A slug that has to drop characters other than `/` and `-`, or that exceeds 63 characters, ends in `-` and the first six hex characters of the SHA-256 of the branch name, and is cut so the whole label stays within 63. A branch switch in the same checkout changes the address.
- **Ports stay derived.** `scripts/ports.ts` still picks the dev port ([0008](0008-per-worktree-local-state.md)). Launch passes it to Portless with `--app-port`, so `strictPort`, `database:reset` and the loopback address keep working.
- **Playwright uses named origins.** Its three servers run at `e2e.<slug>`, `preview.<slug>` and `preview-unguarded.<slug>`, each under `.narrowleaf.localhost`, with the upstream ports `scripts/ports.ts` already derives. Per-run state under `.wrangler/e2e-<run id>` is unchanged. With `CI` set there is no proxy, so Playwright falls back to the loopback ports. `PORTLESS=0` does the same locally.
- **The dev task has its own Pueue group.** `start` adds the task to `narrowleaf-dev` with `--immediate`, and creates that group with no parallel limit (`pueue group add --parallel 0`) or lifts a limit someone set. A long-lived dev server in Pueue's `default` group would hold its only slot and keep every other queued task waiting. Status, logs and stop find a task by label and working directory in any group, so a task started in `default` before this rule is still found and stopped.
- **The dev task gets no credentials.** Pueue stores the environment of the client that added a task and prints it in `pueue status --json`. `start` runs `pueue add` through `env -u NAME …` for every variable whose name contains `KEY`, `TOKEN`, `SECRET`, `PASSWORD` or `CREDENTIAL`, in any case. The dev server reads its secrets from `applications/web/.dev.vars`, not the shell.
- **Worktrunk and Pueue** stop the matching task before they remove a checkout. For a checkout created through Desktop or raw Git, run the explicit stop before native removal. Never stop the shared proxy as part of cleanup.
- **Readiness** needs a verified route owner, the expected upstream port and an HTTPS `GET /sign-in` that returns 200 with the title `Sign in to Narrowleaf` and no redirect. The probe sends the `development-adoption-paused` cookie, so the development user is not adopted and the page renders as an anonymous visitor sees it; without it `/sign-in` redirects to `/inbox` on these hosts ([0042](0042-adopt-the-development-user-on-named-local-hosts.md)). Passkey and capture evidence is recorded separately.
- **Stop ends everything the task started.** Pueue kills the task's own process, but the shell and dev server that pnpm started can outlive it in their own process group and keep the port. `stop` therefore waits for the task to finish and removes it, then ends any process that listens on this checkout's dev port and whose working directory is inside the checkout, with its process group's members that are inside it too (SIGTERM, then SIGKILL after three seconds). It reports success only when the route is gone and the port is free. That sweep happens only after a verified task was stopped. With no verified task, including when Pueue is not running, `stop` signals nothing: it succeeds when nothing holds the route or the port, so a removal is never blocked for someone who never started a server, and otherwise it names what holds them and leaves it alone.
- **Playwright in named mode** runs Chromium with `--ignore-certificate-errors` and waits on the end-to-end server's URL with certificate errors ignored, so the suite needs no `portless trust`. It stops each Portless-wrapped server with SIGTERM and a ten-second grace, because Playwright's default kill strands the dev server and keeps the run from ending. The two preview servers are waited on by port: the guarded build answers 503 everywhere on purpose.
- **Cookies match production.** Over a named HTTPS origin the application sets `__Host-session` with `Secure`, as it does in production, so specs accept either cookie name through `tests/support/session-cookie.ts`.

## Why

Two checkouts should be runnable at once without sharing application state, browser identity or process control, and the address should say which branch it is. A name from the path hash told you nothing and was the same for a different branch, which made two screenshots of "the same address" show different code. Playwright on the same origin shape catches an origin or cookie bug that loopback hides, such as the `__Host-` cookie and the passkey relying-party ID, which is the request host.

Checked on 2026-12-09 with Portless 0.19.0 in HTTPS mode in front of the Vite dev server: the Worker sees the named `https` address as `request.url`, a write with the matching `Origin` returned 303, a wrong or `http` `Origin` returned 403, and three-level names such as `e2e.<slug>.narrowleaf.localhost` get a valid certificate. No forwarded header is trusted.

## Costs

- A branch switch changes the origin, so cookies and passkeys do not follow it. You sign in again, and a passkey made on one branch's address is not offered on another.
- Two branches whose slugs match, such as `steve/foo` and `steve-foo`, claim the same name. Launch reports conflicting ownership instead of taking the route.
- Named HTTPS needs the local certificate authority trusted once with `portless trust`, which asks for `sudo`.
- Playwright needs the proxy running locally, and loopback in CI. Its browsers skip certificate checks in named mode, so a certificate problem would show up for people first, not in the suite.
- A variable the dev server needs from the shell can't have a credential-shaped name; put it in `.dev.vars`. The pattern also drops harmless names such as `STARSHIP_SESSION_KEY`.
- A task added before the group and environment rules stays in `default`, with the environment it was given, until it is stopped and started again.
- Task and route lookup must confirm the checkout before offering controls. Native Desktop or Git removal requires stopping the task first.

## Where it applies

`.config/wt.toml`, `scripts/worktree-bootstrap.ts`, `scripts/worktree-dev.ts` and `scripts/worktree-dev/`, `playwright.config.ts`, `.claude/skills/narrowleaf-worktree/`, and the [worktree delivery contract](../worktree-delivery-contract.md).

## Reopen when

A supported worktree removal can no longer stop its task safely, two checkouts can claim the same route without the conflict being reported, or named HTTPS fails to preserve Narrowleaf's passkey or write-origin behavior. Also if switching branches in a checkout costs more sign-ins than the readable address is worth, or if Pueue stops storing client environments or gains a way to choose which variables a task keeps.
