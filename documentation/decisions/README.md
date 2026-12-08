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

| Record                                                   | Decision                                                                                        | Status             |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-record-architecture-decisions.md)            | Record architecture decisions in this folder                                                    | Accepted           |
| [0002](0002-react-router-on-one-cloudflare-worker.md)    | React 19 and React Router 8 framework mode on one Cloudflare Worker                             | Accepted           |
| [0003](0003-tailwind-and-shadcn-on-base-ui.md)           | Tailwind CSS 4 with shadcn components built on Base UI                                          | Accepted           |
| [0004](0004-durable-object-per-person.md)                | One SQLite Durable Object per person, plus one directory object                                 | Accepted           |
| [0005](0005-passkeys-behind-a-provider-seam.md)          | Passkeys for sign-in, behind a seam that takes other providers                                  | Accepted           |
| [0006](0006-sql-without-an-orm.md)                       | Plain SQL on Durable Object storage, no ORM                                                     | Accepted           |
| [0007](0007-development-user.md)                         | Local development adopts a development user; authorization still runs                           | Accepted           |
| [0008](0008-per-worktree-local-state.md)                 | Every worktree has its own local data, ports and test state                                     | Accepted           |
| [0009](0009-test-stack.md)                               | Vite for builds, Vitest inside workerd, Playwright end to end                                   | Accepted           |
| [0010](0010-design-for-a-remote-mcp-server.md)           | Design now for a remote MCP server with OAuth                                                   | Accepted           |
| [0011](0011-kebab-case-names-and-full-words.md)          | Every name is kebab-case on disk, spelled out in full words, and never versioned                | Proposed           |
| [0012](0012-lint-limits-for-readable-code.md)            | Lint holds every file and function to fixed size, complexity and escape-hatch limits            | Proposed           |
| [0014](0014-lefthook-runs-checks-before-every-commit.md) | Lefthook runs the name check, ESLint and Prettier before every commit                           | Proposed           |
| [0015](0015-task-list-contract.md)                       | Task lists page by key, writes carry their own ids, titles follow one set of input rules        | Proposed           |
| [0016](0016-error-contract-and-request-ids.md)           | Every route answers errors the same way, with a request id that matches the logs                | Proposed           |
| [0017](0017-additive-transactional-schema-migrations.md) | Schema changes run in a transaction, only add, and survive a Worker rollback                    | Proposed           |
| [0018](0018-change-versions-before-sync.md)              | Every write bumps a per-person version, so pages notice changes before sync exists              | Proposed           |
| [0019](0019-each-person-has-a-time-zone.md)              | Each person has a stored time zone, and the server renders dates in it                          | Proposed           |
| [0020](0020-source-layout.md)                            | Source lives in `application/` and `workers/`, beside `scripts/`, `tests/` and `documentation/` | Superseded by 0023 |
| [0021](0021-pnpm-with-pinned-dependencies.md)            | pnpm installs dependencies, and every version is pinned exactly                                 | Accepted           |
| [0022](0022-tests-with-every-change.md)                  | Every change ships with the tests that prove it                                                 | Accepted           |
| [0023](0023-pnpm-workspace.md)                           | The repository is a pnpm 12 workspace with one application and a few source-only packages       | Accepted           |
| [0024](0024-accessibility-target-and-checks.md)          | Every screen meets WCAG 2.2 AA, works from the keyboard, and is checked by axe in every journey | Proposed           |
| [0025](0025-definition-of-ready.md)                      | A Linear issue is Ready only when it is groomed against a recorded commit and can prove itself  | Accepted           |

## Still open

- **Hand-written sessions or an auth library?** The recommendation is hand-written: a few tables and a couple of hundred visible lines. Better Auth expects one shared database, which conflicts with [0004](0004-durable-object-per-person.md). Write a record once this is settled.
- **Account recovery.** Someone who loses every passkey has no way back in. Options: several synced passkeys, recovery codes, or linking a second provider ([0005](0005-passkeys-behind-a-provider-seam.md)). Whatever is chosen, Profile must never let someone remove their last sign-in method.
- **Who can sign up.** Open sign-up lets any visitor create a Durable Object. For the MVP, consider an allow-list or invite codes, plus the sign-up rate limit in [0016](0016-error-contract-and-request-ids.md).
- **Offline or installable.** Loading the application with no connection needs a service worker, which nobody has decided on.

## Writing a record

Copy [`template.md`](template.md) to the next number with a short kebab-case name. The heading is the decision as a sentence, not a topic. Status is one of `Proposed`, `Accepted`, or `Superseded by NNNN`. Never rewrite an accepted record's choice in place: supersede it with a new record and update both statuses and this index.
