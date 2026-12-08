# Narrowleaf

A personal Getting Things Done application: React 19 and React Router 8 on one Cloudflare Worker, with each person's data in their own SQLite Durable Object. Nothing is scaffolded yet. The first build is the steel thread: passkey sign-in, capture into the Inbox, mark done, a Done list, deployed to production.

## Standing orders

- **Ask, don't guess.** When something isn't settled by this file, a decision record or the request (a library, a folder, a behavior, a piece of copy, the scope), stop and ask the owner before going on. Give two to four concrete options, put your recommendation first and mark it "(Recommended)", and say what each option costs. Ask related questions together, in one message. Don't ask about anything a record or this file already answers.
- **Build the MVP, leave room for the roadmap.** Don't build beyond the current scope, but don't make a choice that blocks what's planned: more sign-in providers, the remote MCP server, projects, contexts, waiting-for and live sync. If a choice would box later work in, raise it.
- **Commit only when asked.** See [Git](#git).

## Check the decision records before planning

Before you plan, scope or start any non-trivial work, including before writing an issue or a scope document:

1. Read `documentation/decisions/README.md` and open every record whose "Where it applies" touches the work.
2. In the plan, name the records it relies on.
3. If the plan conflicts with an accepted record, or trips a record's "Reopen when" line, stop and tell the owner which record and why. Don't work around it quietly. The way forward is to change the plan, or to draft a superseding record for the owner to accept.
4. If the work makes a new architectural choice (a library, a boundary, a storage shape, a testing rule), add a record in the same change, using `documentation/decisions/template.md`, and update the index.

## Layout

A pnpm workspace ([0023](documentation/decisions/0023-pnpm-workspace.md)):

| Folder                 | Holds                                                                            |
| ---------------------- | -------------------------------------------------------------------------------- |
| `applications/web/`    | The one deployable Worker: React Router, middleware, routes and the Worker entry |
| `packages/domain/`     | Pure task rules and types, with no Cloudflare APIs                               |
| `packages/storage/`    | The `OwnerStore` and `Directory` Durable Object classes and their migrations     |
| `packages/components/` | shadcn components on Base UI, and Narrowleaf's own composed components           |
| `scripts/`             | Repository checks and local tooling                                              |
| `documentation/`       | Decision records, and anything a later session needs                             |
| `tmp/`                 | Scratch space, ignored by Git                                                    |

`web` may import all three packages; `storage` and `components` may import only `domain`; `domain` imports nothing from the workspace. A package exposes explicit subpath exports, never an index file. Paths inside follow the naming rules: `library/authentication/providers/`, not `lib/auth/providers/`. Some older records use names that break this, such as `workers/app.ts` and `app/`; translate them into this layout when you build them.

## Tooling

- **pnpm 12** through Corepack (`corepack pnpm …` if `pnpm` isn't 12), with every dependency pinned to an exact version: no `^` or `~`, shared versions in the workspace catalog, and `pnpm-lock.yaml` committed. Use `pnpm exec`, not `npx`. Install scripts are blocked unless `allowBuilds` in `pnpm-workspace.yaml` allows them. Node 24 or later ([0021](documentation/decisions/0021-pnpm-with-pinned-dependencies.md)).
- **Lefthook** runs the name check, Prettier and ESLint on every commit ([0014](documentation/decisions/0014-lefthook-runs-checks-before-every-commit.md)). Never skip it with `--no-verify`; fix what it reports.
- **Scripts:** `pnpm run lint`, `pnpm run format` and `pnpm run test`. Add new checks as scripts, so the hook and CI run the same command.
- **Builds and tests:** Vite, Vitest inside workerd, and Playwright ([0009](documentation/decisions/0009-test-stack.md)).

## Rules the code keeps

The records are the source; this is the short version.

- **Authorization is structural.** Only middleware (and later the MCP token check) calls `getByName` on the owner namespace. Routes use the stub from context and never pick an object from a URL, form field or header. Someone else's id returns 404 ([0004](documentation/decisions/0004-durable-object-per-person.md)).
- **Domain operations live on `OwnerStore`** as RPC methods. Route actions stay thin, so MCP tools can be thin too ([0010](documentation/decisions/0010-design-for-a-remote-mcp-server.md)).
- **Loaders read, actions write, and forms work without JavaScript** ([0002](documentation/decisions/0002-react-router-on-one-cloudflare-worker.md)). Writes reject a foreign `Origin` with 403.
- **Plain SQL, no ORM.** Schema changes are per object, transactional and additive only ([0006](documentation/decisions/0006-sql-without-an-orm.md), [0017](documentation/decisions/0017-additive-transactional-schema-migrations.md)).
- **Sign-in providers** are one module each, with `start` and `finish` ending in a `VerifiedIdentity` ([0005](documentation/decisions/0005-passkeys-behind-a-provider-seam.md)).
- **Lists and writes follow the task-list and error contracts:** keyset paging with an opaque cursor, client-generated ids so a retry never duplicates, titles capped at 500 graphemes, and one set of status codes with a request id on every error ([0015](documentation/decisions/0015-task-list-contract.md), [0016](documentation/decisions/0016-error-contract-and-request-ids.md)).
- **Every write bumps the person's change version** in the same transaction, so pages can notice changes from elsewhere and sync can build on it later ([0018](documentation/decisions/0018-change-versions-before-sync.md)). Dates and day groups render in the person's saved time zone ([0019](documentation/decisions/0019-each-person-has-a-time-zone.md)).
- **The development user changes who you are, never what you can touch** ([0007](documentation/decisions/0007-development-user.md)). Local data and ports belong to the worktree ([0008](documentation/decisions/0008-per-worktree-local-state.md)).

## Naming and readability

Name things the way [0011](documentation/decisions/0011-kebab-case-names-and-full-words.md) says: kebab-case file and directory names, full words instead of abbreviations (`application`, `documentation`, `configuration`, `request`, `properties`), and no versioned file names such as `-2`, `-old`, `-legacy` or `-v2`. Replace the file instead.

Keep code inside the limits in [0012](documentation/decisions/0012-lint-limits-for-readable-code.md): files under 600 lines of code, functions under 80, cyclomatic complexity 10, nesting 3, parameters 3, no `any`, no barrel files, named exports. When you hit a limit, split the code. Don't add a disable comment; the limits can't be disabled inline.

## Interface

The visual reference is the mockup canvas, [Narrowleaf steel thread mockups](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc): desktop and phone screens, Profile, and a "States and errors" page. Build to it, and ask before departing from it.

- **Components:** shadcn on Base UI ([0003](documentation/decisions/0003-tailwind-and-shadcn-on-base-ui.md)). Colors come from the theme roles in the stylesheet (`background`, `primary`, `muted-foreground`, `border`, `success`, `warning`), never raw values.
- **No cards by default.** Don't wrap sections in cards, and never put a card or a table inside a card.
- **No extra prose.** Cut any sentence the screen works without. A label the context already makes obvious is screen-reader-only, but it's still there.
- **Navigation is for lists.** To do and Done are filters on a list, not navigation items. The navigation will grow to hold many lists.
- **Destructive actions go in a menu**, such as Sign out in the account menu, not as a top-level button.
- **Controls look like what they do.** A sort control has to read as a sort control.
- **Failures keep the person's work.** When a save fails, keep the text or the row and offer "Try again". Nothing is optimistic without a rollback path.
- **Accessibility is WCAG 2.2 AA:** landmarks, one `h1`, a skip link, visible focus, 44 px touch targets, `dir="auto"` on user text, reduced motion respected, and `min-height` rather than fixed heights. Focus moves to a sensible place after an item leaves a list.
- **Responsive:** phone layouts are designed at 390 px and must still work at 320 px. Every screen needs empty, long-content, error and slow states, not only the happy path.

## Tests

From [0022](documentation/decisions/0022-tests-with-every-change.md):

- Every behavior change adds or updates a Vitest test, which runs inside workerd against real local Durable Objects.
- A change to a user journey updates its Playwright spec.
- A change to authorization or isolation includes a test that fails if isolation breaks. Prove it can fail once (for example, make middleware trust the cookie's user id), then revert.
- Work is done when typecheck, lint, the format check, Vitest and Playwright all pass locally. CI runs the same checks on the pull request.

## Linear

Work is tracked in the Linear team `NL`. New issues start in Backlog and move to Ready only when they pass [the definition of ready](documentation/definition-of-ready.md) and the owner agrees ([0025](documentation/decisions/0025-definition-of-ready.md)). Groom with a direct question to the owner as each question comes up, and write the answer into the issue. Before starting a Ready issue, run its staleness check and skip it if anything blocks it.

Use the skills in `.agents/skills/`: `plan-work` to break work into a project and issues, `groom-backlog` to take issues to Ready, and `check-readiness` to check one issue or project. Use `obsidian-vault` when asked to put something in the second brain: the Narrowleaf Obsidian vault, whose path is in the untracked `CLAUDE.local.md`.

No issue or project moves to Ready until the `junior-engineer` agent passes it ([0026](documentation/decisions/0026-junior-engineer-review-gates-ready.md)). The agent runs on Sonnet and asks whatever a smaller model would need answered to build the issue in one go. The one exception is a small issue that Jev classifies as small and the owner approves: it takes the fast path, with a light checklist and a `Fast path` stamp in place of the review ([0031](documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md)).

## Git

- One branch per change. Never commit to `main`.
- Commit only when the owner asks.
- Changes reach `main` through a pull request whose checks pass. Merging to `main` deploys to production.

## Settled since the first draft

Sessions are hand-written ([0027](documentation/decisions/0027-hand-written-sessions.md)). Sign-up needs an invite code ([0028](documentation/decisions/0028-sign-up-needs-an-invite-code.md)). Recovery is a second passkey in Profile ([0029](documentation/decisions/0029-recovery-is-a-second-passkey.md)). There's no service worker yet, and offline is a banner ([0030](documentation/decisions/0030-no-service-worker-yet.md)).

## Scratch space

Use `tmp/` at the repository root for working notes, checklists and drafts that shouldn't be committed. It's ignored by Git except its README, and each worktree has its own. Don't put anything there that another worktree or a later session needs; that belongs in `documentation/`.
