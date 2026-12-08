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

| Record | Decision | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions in this folder | Accepted |
| [0002](0002-react-router-on-one-cloudflare-worker.md) | React 19 and React Router 8 framework mode on one Cloudflare Worker | Accepted |
| [0003](0003-tailwind-and-shadcn-on-base-ui.md) | Tailwind CSS 4 with shadcn components built on Base UI | Accepted |
| [0004](0004-durable-object-per-person.md) | One SQLite Durable Object per person, plus one directory object | Accepted |
| [0005](0005-passkeys-behind-a-provider-seam.md) | Passkeys for sign-in, behind a seam that takes other providers | Accepted |
| [0006](0006-sql-without-an-orm.md) | Plain SQL on Durable Object storage, no ORM | Accepted |
| [0007](0007-development-user.md) | Local development adopts a development user; authorization still runs | Accepted |
| [0008](0008-per-worktree-local-state.md) | Every worktree has its own local data, ports and test state | Accepted |
| [0009](0009-test-stack.md) | Vite for builds, Vitest inside workerd, Playwright end to end | Accepted |
| [0010](0010-design-for-a-remote-mcp-server.md) | Design now for a remote MCP server with OAuth | Accepted |

## Still open

- **Hand-written sessions or an auth library?** The recommendation is hand-written: a few tables and a couple of hundred visible lines. Better Auth expects one shared database, which conflicts with [0004](0004-durable-object-per-person.md). Write a record once this is settled.
- **Top-level source layout.** The records name `app/` (React Router's default), `workers/` for the Worker entry and Durable Object classes, `scripts/` and `tests/`. Nothing is scaffolded yet; confirm the layout before the first code lands, then record it.

## Writing a record

Copy [`template.md`](template.md) to the next number with a short kebab-case name. The heading is the decision as a sentence, not a topic. Status is one of `Proposed`, `Accepted`, or `Superseded by NNNN`. Never rewrite an accepted record's choice in place: supersede it with a new record and update both statuses and this index.
