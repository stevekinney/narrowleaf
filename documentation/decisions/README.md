# Architecture decision records

One file per decision. A record says what we chose, why, what it costs, and what would make us look again. Records are short on purpose: if a record needs a design document, link to one.

## Check these before you plan

Before you plan, scope or start new work:

1. Read the index below and open every record whose "Where it applies" touches the work.
2. If the plan fits the accepted records, say which ones it relies on.
3. If the plan conflicts with an accepted record, stop and say so. Either change the plan, or write a new record that supersedes the old one, and get it accepted before the work starts.
4. If the work makes a new choice that someone would otherwise have to rediscover (a library, a boundary, a storage shape, a testing rule), add a record in the same change.

A record's "Reopen when" line is a tripwire. If the work you're planning trips one, raise it before building.

## Index

| Record                                                                                          | Decision                                                                                             | Status             |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-record-architecture-decisions.md)                                                   | Record architecture decisions in this folder                                                         | Accepted           |
| [0002](0002-react-router-on-one-cloudflare-worker.md)                                           | React 19 and React Router 8 framework mode on one Cloudflare Worker                                  | Accepted           |
| [0003](0003-tailwind-and-shadcn-on-base-ui.md)                                                  | Tailwind CSS 4 with shadcn components built on Base UI                                               | Accepted           |
| [0004](0004-durable-object-per-person.md)                                                       | One SQLite Durable Object per person, plus one directory object                                      | Accepted           |
| [0005](0005-passkeys-behind-a-provider-seam.md)                                                 | Passkeys for sign-in, behind a seam that takes other providers                                       | Accepted           |
| [0006](0006-sql-without-an-orm.md)                                                              | Plain SQL on Durable Object storage, no ORM                                                          | Accepted           |
| [0007](0007-development-user.md)                                                                | Local development adopts a development user; authorization still runs                                | Superseded by 0042 |
| [0008](0008-per-worktree-local-state.md)                                                        | Every worktree has its own local data, ports and test state                                          | Accepted           |
| [0009](0009-test-stack.md)                                                                      | Vite for builds, Vitest inside workerd, Playwright end to end                                        | Accepted           |
| [0010](0010-design-for-a-remote-mcp-server.md)                                                  | Design now for a remote MCP server with OAuth                                                        | Superseded by 0034 |
| [0011](0011-kebab-case-names-and-full-words.md)                                                 | Every name is kebab-case on disk, spelled out in full words, and never versioned                     | Accepted           |
| [0012](0012-lint-limits-for-readable-code.md)                                                   | Lint holds every file and function to fixed size, complexity and escape-hatch limits                 | Accepted           |
| [0014](0014-lefthook-runs-checks-before-every-commit.md)                                        | Lefthook runs the name check, ESLint and Prettier before every commit                                | Accepted           |
| [0015](0015-task-list-contract.md)                                                              | Task lists page by key, writes carry their own ids, titles follow one set of input rules             | Accepted           |
| [0016](0016-error-contract-and-request-ids.md)                                                  | Every route answers errors the same way, with a request id that matches the logs                     | Superseded by 0035 |
| [0017](0017-additive-transactional-schema-migrations.md)                                        | Schema changes run in a transaction, only add, and survive a Worker rollback                         | Accepted           |
| [0018](0018-change-versions-before-sync.md)                                                     | Every write bumps a per-person version, so pages notice changes before sync exists                   | Superseded by 0036 |
| [0019](0019-each-person-has-a-time-zone.md)                                                     | Each person has a stored time zone, and the server renders dates in it                               | Accepted           |
| [0020](0020-source-layout.md)                                                                   | Source lives in `application/` and `workers/`, beside `scripts/`, `tests/` and `documentation/`      | Superseded by 0023 |
| [0021](0021-pnpm-with-pinned-dependencies.md)                                                   | pnpm installs dependencies, and every version is pinned exactly                                      | Accepted           |
| [0022](0022-tests-with-every-change.md)                                                         | Every change ships with the tests that prove it                                                      | Accepted           |
| [0023](0023-pnpm-workspace.md)                                                                  | The repository is a pnpm 12 workspace with one application and a few source-only packages            | Accepted           |
| [0024](0024-accessibility-target-and-checks.md)                                                 | Every screen meets WCAG 2.2 AA, works from the keyboard, and is checked by axe in every journey      | Accepted           |
| [0025](0025-definition-of-ready.md)                                                             | A Linear issue is Ready only when it is groomed against a recorded commit and can prove itself       | Accepted           |
| [0026](0026-junior-engineer-review-gates-ready.md)                                              | A junior engineer review on Sonnet must pass an issue before it can be Ready                         | Accepted           |
| [0027](0027-hand-written-sessions.md)                                                           | Sessions are hand-written and live in each person's own object                                       | Accepted           |
| [0028](0028-sign-up-needs-an-invite-code.md)                                                    | Creating an account needs an invite code                                                             | Accepted           |
| [0029](0029-recovery-is-a-second-passkey.md)                                                    | Account recovery is a second passkey, managed in Profile                                             | Accepted           |
| [0030](0030-no-service-worker-yet.md)                                                           | The MVP has no service worker; offline is a banner                                                   | Accepted           |
| [0031](0031-small-issues-take-a-fast-path-to-ready.md)                                          | Small issues that Jev classifies and the owner approves take a fast path to Ready                    | Accepted           |
| [0032](0032-contract-before-issues.md)                                                          | A project's shared names are settled in a merged contract before its issues are drafted              | Accepted           |
| [0033](0033-link-next-actions-to-original-captures.md)                                          | Keep captures and authored next actions as separate linked records                                   | Accepted           |
| [0034](0034-scope-and-revoke-mcp-client-grants.md)                                              | Scope MCP grants to read and capture and enforce revocation in OwnerStore                            | Accepted           |
| [0035](0035-preserve-clarify-drafts-and-structure-mcp-errors.md)                                | Keep Clarify drafts on temporary failures and structure MCP tool errors                              | Accepted           |
| [0036](0036-refresh-the-open-inbox-after-remote-capture.md)                                     | Refresh the open Inbox after remote capture while preserving reading position                        | Accepted           |
| [0037](0037-keep-web-fixtures-in-test-support.md)                                               | Shared web fixtures live in test-support                                                             | Accepted           |
| [0038](0038-compose-the-local-worktree-lifecycle.md)                                            | Worktrunk, Portless, and Pueue compose the local worktree lifecycle                                  | Superseded by 0041 |
| [0039](0039-rename-the-production-user-durable-object.md)                                       | Register the production Durable Object as User and retain the local namespace                        | Accepted           |
| [0040](0040-agents-merge-into-project-branches-and-the-owner-merges-main.md)                    | Agents merge into project branches on their own, and only the owner merges into main                 | Accepted           |
| [0041](0041-name-local-addresses-from-the-branch.md)                                            | Worktrunk, Portless and Pueue compose the local worktree lifecycle; the branch names the address     | Accepted           |
| [0042](0042-adopt-the-development-user-on-named-local-hosts.md)                                 | Adopt the development user on loopback and named local hosts                                         | Accepted           |
| [0043](0043-the-worktree-plugin-enforces-and-extends-the-session.md)                            | The worktree plugin enforces the repository's rules and extends what Claude can do                   | Proposed           |
| [0044](0044-bind-oauth-consent-to-the-browser-and-serve-mcp-only-from-a-configured-resource.md) | Bind each OAuth consent to the browser that opened it, and serve MCP only from a configured resource | Accepted           |

## Settled from the old open list

- Sessions are hand-written: [0027](0027-hand-written-sessions.md).
- Account recovery is a second passkey in Profile: [0029](0029-recovery-is-a-second-passkey.md).
- Sign-up needs an invite code: [0028](0028-sign-up-needs-an-invite-code.md).
- No service worker yet; offline is a banner: [0030](0030-no-service-worker-yet.md).

## Writing a record

Copy [`template.md`](template.md) to the next number with a short kebab-case name. The heading is the decision as a sentence, not a topic. Status is one of `Proposed`, `Accepted`, or `Superseded by NNNN`. Never rewrite an accepted record's choice in place: supersede it with a new record and update both statuses and this index.
