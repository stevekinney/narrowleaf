# Narrowleaf worktree delivery contract

Two agents can work on Narrowleaf at once. Each should be able to create a runnable checkout, open its own browser address, inspect and stop its own process, and see where the change stands in delivery. The project teaches those pieces in order. The opening example uses two checkouts, Inbox shortcuts and passkey recovery, and returns to those same checkouts for every demonstration.

## Amended 2026-12-09

The owner changed three decisions before delivery ([0041](decisions/0041-name-local-addresses-from-the-branch.md), [0042](decisions/0042-adopt-the-development-user-on-named-local-hosts.md)). Where this document and an issue's text disagree, this document wins:

- The HTTPS label comes from the checked-out branch, not a hash of the checkout path. A branch switch changes the address.
- The development user is adopted on `*.narrowleaf.localhost` as well as loopback.
- Playwright's dev and preview servers run on named origins. Its per-run state is unchanged, and `CI` and `PORTLESS=0` fall back to loopback ports, and so does a run where Portless cannot name the servers, with a warning.

The Pueue task label stays derived from the canonical checkout path, because a task belongs to a directory, not to a branch.

## Teaching sequence

```text
Before   Manual checkout setup → Vite prints a port → find the right terminal
         Linear issue → GitHub checks → Cloudflare deployment and smoke evidence

After    Worktrunk creates the checkout → Portless gives it an HTTPS address
         Pueue owns the task → Claude Code shows its state and delivery evidence
```

Use one parent issue for each tool. Its opening explains the problem, the tool’s responsibility, and the before and after states. Child issues carry independent changes, exact checks, native dependencies, and one piece of demonstration evidence each. The teaching order is Worktrunk, Portless, Pueue, then Claude Code. Labels in this document identify planned work before Linear assigns issue numbers.

## Owner decisions

- Derive the HTTPS label from the checked-out branch: lowercase, each run of characters outside `a-z` and `0-9` becomes one `-`, ends trimmed. A detached HEAD uses the checkout folder's name. A slug that drops characters other than `/` and `-`, or exceeds 63 characters, gets a `-` and six hex characters of the branch name's SHA-256, within 63 in all. A branch switch changes the origin, so run the launch again after one.
- For readiness, verify route ownership and the upstream port, then request HTTPS `GET /sign-in` with only the `development-adoption-paused` cookie, which stops the development user being adopted so the page renders for an anonymous visitor ([0041](decisions/0041-name-local-addresses-from-the-branch.md)). Require HTTP 200 and the title `Sign in to Narrowleaf`. Use the existing two-minute dev-server startup budget. Verify real passkey sign-in and capture separately.
- Start only on request. A bootstrapped Desktop checkout can start and stop the same way as a Worktrunk checkout. Stop before native Desktop or raw Git removal. Worktrunk performs teardown for removals it owns.
- Keep the existing dev port, loopback address, seeding, and checkout-local persistence. Leave Playwright’s per-run state and existing production delivery unchanged. Playwright's three servers use `e2e.`, `preview.` and `preview-unguarded.` names under the same slug, and fall back to the loopback ports when `CI` is set or `PORTLESS=0`. Provider tabs read evidence and link to its source. Deploying or running smoke checks from the mod is outside this project.

## Shared names and ownership

| Work | Owns                                                                                       | Observable result                                                                                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1   | `.config/wt.toml` creation hook                                                            | `wt switch --create <branch>` finishes with dependencies and local defaults present, and no dev process started.                                                                                                  |
| P1   | `scripts/worktree-dev/checkout.ts` and the `launch` operation of `scripts/worktree-dev.ts` | Commands run from the canonical checkout. The label is the branch slug from the owner decisions above. The DNS suffix is `.narrowleaf.localhost`.                                                                 |
| P2   | `scripts/worktree-dev/readiness.ts` and the `probe` operation                              | `wt switch <branch> --execute node -- scripts/worktree-dev.ts launch` starts the foreground server. `node scripts/worktree-dev.ts probe` verifies the named route and the sign-in document from another terminal. |
| Q1   | `scripts/worktree-dev/pueue.ts` and the `start`, `status`, `logs`, and `stop` operations   | The CLI resolves one task scoped to the checkout. `node scripts/worktree-dev.ts status --json` is the read interface for the mod.                                                                                 |
| Q2   | `.config/wt.toml` removal hook                                                             | Before removal, Worktrunk calls `node scripts/worktree-dev.ts stop` and confirms no owned route remains.                                                                                                          |
| C1   | `.claude/skills/narrowleaf-worktree/` and its `hooks/register.tsx` module                  | A status line above the prompt and one `Details` pane load in an interactive session.                                                                                                                             |
| C2   | Plugin Local tab                                                                           | Reads the CLI status and invokes its task actions with separate arguments from the effective session checkout.                                                                                                    |
| C3   | Plugin Linear tab                                                                          | Shows the selected issue, blockers, grooming evidence, and acceptance evidence.                                                                                                                                   |
| C4   | Plugin Cloudflare tab                                                                      | Shows serving versions and matching evidence for the selected account and environment.                                                                                                                            |
| C5   | Plugin Pull requests tab                                                                   | Uses the Linear lookup from C3 and the version evidence from C4 when rendering repository pull requests.                                                                                                          |
| C6   | Plugin evidence explanation actions                                                        | Explains the selected Local, Linear, or Cloudflare evidence on request.                                                                                                                                           |

The `launch` operation runs Portless for one name, using the port from `scripts/ports.ts`, and runs the same dev server as `pnpm run dev` (`pnpm --filter @narrowleaf/web run dev`) with `--host 127.0.0.1 --port <port> --strictPort`, so Portless has a loopback upstream. It runs in the foreground and remains usable for diagnosis after Pueue adopts it. Q1 makes `start` the normal background path and invokes that same operation. W1 uses `LEFTHOOK=0 pnpm install --frozen-lockfile` in the new checkout and copies `applications/web/.dev.vars.example` only when `applications/web/.dev.vars` is absent. It never copies state or secrets from another checkout.

## Local evidence and actions

- `status --json` returns `checkoutPath`, `state`, and `observedAt`, with `taskId`, `httpsUrl`, `loopbackUrl`, and `reason` when known. `state` is one of `stopped`, `queued`, `paused`, `starting`, `ready`, `failed`, `unavailable`, or `external`. Unknown or conflicting ownership returns `unavailable` and disables process actions. A stashed task displays as paused with its reason.
- Derive the Pueue label from the canonical checkout path: `narrowleaf-` and the first eight hex characters of its SHA-256. Verify the exact label and working directory before using a task ID. Match the live Portless route on upstream port, and on hostname only when the route is first registered; after a branch switch the observed hostname can differ from the one the branch now implies, and status reports that as a reason while the route stays verified. With Portless 0.19.0, verify the route PID’s working directory using the platform’s process inspection. On macOS, `lsof -a -p <pid> -d cwd -Fn` exposes that directory. A static alias or an unverifiable process cannot establish ownership. Repeat the live lookup before acting.
- `stopped` requires successful task and route queries with no active match. `starting` means an owned task is running and readiness is still pending. `ready` also requires the HTTPS probe. A verified independently started route can be `external` and offer Open app. A task exit or expired startup window can be `failed`. A route lookup or trust failure never becomes `stopped`.
- `start` reuses an already verified active task. Duplicate or ambiguous ownership is surfaced. `logs` and `stop` accept the current verified task only. `stop` is safe to repeat when both lookups confirm there is nothing to stop. Never stop the shared daemon or proxy as part of checkout cleanup. With a verified task, `stop` also ends processes the task left holding this checkout's dev port, each confirmed to be inside the checkout; with no verified task it signals nothing, succeeds only if the route and port are free, and otherwise names what holds them. `start` refuses to add a task while one that never became ready is still running; stop it first.
- Probe with certificate validation enabled and no browser cookies; the one cookie it sends is `development-adoption-paused`, named above. Do not follow a redirect for readiness. Trust the local Portless certificate interactively before using it under Pueue. Passkey proof exercises the named HTTPS origin and records the result of sign-in and task capture.

## Delivery evidence

Use the effective session checkout for the Local tab even when Claude Code Desktop loads the plugin from the main checkout. The band shows the issue and one relevant condition, with Details opening the tab behind it. Keep the active tab and current observations in `$.state`. Use `$.store` for preferences and small snapshots scoped to the selected provider targets. Rendering draws from observations. Fetches start from explicit refresh or a visible stale view. Model calls run only on user action.

The Linear tab verifies the issue link or allows explicit selection, and records blockers, grooming freshness, and evidence per criterion. The pull request queue tracks checks at the pull request head and counts unresolved review threads after pagination finishes. The Cloudflare tab distinguishes serving versions, deployments, and smoke. Associate smoke with its verified environment and Worker version. The existing `Deploy` workflow has no smoke step. Where evidence cannot be tied to the serving version, display unknown.

Use the checkout’s Git remote for repository resolution, a configured Linear workspace when applicable, and an explicitly selected Cloudflare account and environment. Keep credential material out of snapshots and use authenticated read-only provider access. Refresh each resource on its own freshness criteria. Use conditional GitHub REST requests where an ETag is available. Keep the last successful snapshot and its timestamp on provider backoff. Do not treat an unchanged pull request list as unchanged checks or reviews.

## Prerequisite edges

```text
W1 → P1 → P2 → Q1 → Q2 → C1
C1 → C2, C3, C4
C3 + C4 → C5
C2 + C3 + C4 → C6
```

## Verification

- For W1 and Q2 inspect the hooks with `wt hook pre-start --dry-run` and `wt hook pre-remove --dry-run`. Verify creation and removal with two owned disposable checkouts, and record which command failed if either boundary is unavailable.
- For P1, P2, and Q1 run `node scripts/ports.ts --dev`, `portless list --json`, `pueue status --json`, and the relevant `node scripts/worktree-dev.ts` operation. Exercise branch switching at the same path, separate routes, the HTTPS probe, passkey sign-in and capture, and stopping one task while the other still serves.
- For C1 through C6 use `claude plugin validate .claude/skills/narrowleaf-worktree` and `claude plugin test .claude/skills/narrowleaf-worktree`. Test provider and task boundaries with deterministic observations. Verify interactive keyboard focus and scoped actions in terminal and Desktop sessions. Use a separately selected live read-only provider check for each remote tab.

## Stack facts

- Worktrunk 0.83.0 exposes `pre-start` and `pre-remove` and previews them with `wt hook <type> --dry-run`. The creation hook completes before an explicit `wt switch --execute` command starts. See [Worktrunk hooks](https://worktrunk.dev/hook/) and [Worktrunk switch](https://worktrunk.dev/switch/).
- Portless 0.19.0 supports fixed application ports and a named launch. The published executable exposes `portless list --json` with hostname, URL, port, PID, and registration time for a live route. Its `get` does not support `--running` or expose a checkout path. The published runtime and macOS `lsof` command were inspected. Named HTTPS sign-in remains a P2 implementation proof. See [Portless 0.19.0](https://www.npmjs.com/package/portless/v/0.19.0).
- Pueue 4.0.5 exposes working-directory and label arguments, task ID output, JSON status, task-specific `follow`, and task-specific `kill`. Check the working directory as well as the label. See [Pueue](https://github.com/Nukesor/pueue).
- Claude Code 2.1.340 exposes `claude plugin validate` and `claude plugin test`. A separate research example passed a mounted terminal band redraw test. This project verifies actual terminal focus and the project plugin loading path. See [Mods interface](https://code.claude.com/docs/en/plugins/mods/interface), [Mods testing](https://code.claude.com/docs/en/plugins/mods/test), and [plugin loading](https://code.claude.com/docs/en/plugins/loading).
- The app’s accepted boundaries come from [development-user adoption](decisions/0042-adopt-the-development-user-on-named-local-hosts.md), [worktree-local state](decisions/0008-per-worktree-local-state.md), [passkeys](decisions/0005-passkeys-behind-a-provider-seam.md), [sessions](decisions/0027-hand-written-sessions.md), and [tests with behavior changes](decisions/0022-tests-with-every-change.md).
