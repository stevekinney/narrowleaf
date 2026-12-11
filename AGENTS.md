# Narrowleaf

A personal Getting Things Done application: React 19 and React Router 8 on one Cloudflare Worker, with each person's data in their own SQLite Durable Object. The pnpm workspace, the web Worker and the test harness are scaffolded (NL-1, NL-3). The rest of the first build is the steel thread: passkey sign-in, capture into the Inbox, mark done, a Done list, deployed to production.

## Standing orders

- **Ask, don't guess.** When something isn't settled by this file, a decision record or the request (a library, a folder, a behavior, a piece of copy, the scope), stop and ask the owner before going on. Give two to four concrete options, put your recommendation first and mark it "(Recommended)", and say what each option costs. Ask related questions together, in one message. Don't ask about anything a record or this file already answers.
- **Build the MVP, leave room for the roadmap.** Don't build beyond the current scope, but don't make a choice that blocks what's planned: more sign-in providers, the remote MCP server, projects, contexts, waiting-for and live sync. If a choice would box later work in, raise it.
- **Commit only when asked.** See [Git](#git).

## Check the decision records before planning

Before you plan, scope or start any non-trivial work, including before writing an issue or a scope document:

1. Read `documentation/decisions/README.md` and open every record whose "Where it applies" touches the work.
2. In the plan, name the records it relies on.
3. If the plan conflicts with an accepted record, or trips a record's "Reopen when" line, stop and tell the owner which record and why. Don't work around it quietly. The way forward is to change the plan, or to draft a superseding record for the owner to accept.
4. If the work makes a new architectural choice (a library, a boundary, a storage shape, a testing rule), add a record in the same change, using `documentation/decisions/template.md`, and update the index. Take the number from a fresh directory listing right before you write the file, not from the index or memory: other sessions write records in this checkout too. Gaps in the numbering are fine. Never reuse a number, and never renumber a record another session created.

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
- **Scripts:** `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check`, `pnpm run test` and `pnpm run test:end-to-end`. Add new checks as scripts, so the hook and CI run the same command. Name the production deploy script `release`: `pnpm deploy` runs pnpm's built-in command, never a script.
- **Pins that are too new.** When `pnpm install` refuses a pinned version because of its release age, add that exact `name@version` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` and say so in the pull request.
- **TypeScript stays on 6.0** until typescript-eslint supports 7.
- **Other worktrees share this machine.** In a throwaway copy or an extra worktree, install with `LEFTHOOK=0 pnpm install`, because `lefthook install` rewrites the shared `.git/hooks/pre-commit`. Never `pkill -f vite` or `pkill -f "react-router dev"`: stop only the processes you started.
- **Named local addresses.** Each checkout's dev server runs behind `https://<branch-slug>.narrowleaf.localhost` through Portless, and Playwright's servers use `e2e.`, `preview.` and `preview-unguarded.` names under the same slug. Start, stop and inspect with `node scripts/worktree-dev.ts start|stop|status|logs|probe`. `stop` touches only this checkout's verified task and what that task left on its port, and succeeds only when the route and port are free; use it, not `kill`, `pkill` or Pueue directly ([0041](documentation/decisions/0041-name-local-addresses-from-the-branch.md)).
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
- **The development user changes who you are, never what you can touch** ([0042](documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md)). Local data and ports belong to the worktree ([0008](documentation/decisions/0008-per-worktree-local-state.md)). Production builds leave out the development user and `/development/seed`, so until passkey sign-up ships, trying the application means running it locally.

## Naming and readability

Name things the way [0011](documentation/decisions/0011-kebab-case-names-and-full-words.md) says: kebab-case file and directory names, full words instead of abbreviations (`application`, `documentation`, `configuration`, `request`, `properties`), and no versioned file names such as `-2`, `-old`, `-legacy` or `-v2`. Replace the file instead.

Keep code inside the limits in [0012](documentation/decisions/0012-lint-limits-for-readable-code.md): files under 600 lines of code, functions under 80, cyclomatic complexity 10, nesting 3, parameters 3, no `any`, no barrel files, named exports. When you hit a limit, split the code. Don't add a disable comment; the limits can't be disabled inline.

When the full-words rule flags a name from another library's API, allow it in `eslint.config.ts`, never with a disable comment. A name used across the code base (`tsconfigRootDir`) goes in `thirdPartyNames` with a comment naming the API. A name only configuration files need (`env`, `testDir`, `configPath`) goes in the per-file block's `allowList`. The root component is `Application`, because `App` is banned.

## Interface

The visual reference is the mockup canvas, [Narrowleaf steel thread mockups](https://claude.ai/artifact/1gWP5shNHxMiqZzZjNZAFc): desktop and phone screens, Profile, and a "States and errors" page. Build to it, and ask before departing from it. Where the canvas and a decision record disagree, the record wins until the owner says otherwise: raise the mismatch.

- **Reading the canvas.** It's a design-type artifact, so `read_artifact` returns only the type's instructions. Call `list_files` on it, then `read_file` on `project/<Name>.dc.html`. `project/canvas.json` lists every artboard and its size. The `State*.dc.html` files import a screen with a fixed `scenario`.
- **Editing the canvas.** Several sessions edit it. Re-read the files you'll change, publish only those files against the live version, and after a conflict re-read and merge; never overwrite another session's files. Show a state as a `scenario` on the real artboard plus a wrapper on the "States and errors" page, never as a copied screen. A change to a desktop artboard makes the same change to its phone artboard in the same publish.

- **Components:** shadcn on Base UI ([0003](documentation/decisions/0003-tailwind-and-shadcn-on-base-ui.md)). Colors come from the theme roles in the stylesheet (`background`, `primary`, `muted-foreground`, `border`, `success`, `warning`), never raw values.
- **No cards by default.** Don't wrap sections in cards, and never put a card or a table inside a card.
- **No extra prose.** Cut any sentence the screen works without. A label the context already makes obvious is screen-reader-only, but it's still there.
- **Navigation is for lists.** To do and Done are filters on a list, not navigation items. The navigation will grow to hold many lists.
- **Destructive actions go in a menu**, such as Sign out in the account menu, not as a top-level button.
- **Controls look like what they do.** A sort control has to read as a sort control.
- **Capture and lists.** The capture field's label is screen-reader-only and its submit button sits inside the field. No count or order caption goes under a list's heading.
- **Failures keep the person's work.** When a save fails, keep the text or the row and offer "Try again". Nothing is optimistic without a rollback path.
- **Accessibility is WCAG 2.2 AA** ([0024](documentation/decisions/0024-accessibility-target-and-checks.md)): landmarks, one `h1`, a skip link, visible focus, 44 px touch targets, `dir="auto"` on user text, reduced motion respected, and `min-height` rather than fixed heights. Focus moves to a sensible place after an item leaves a list.
- **Responsive:** phone layouts are designed at 390 px and must still work at 320 px. Every screen needs empty, long-content, error and slow states, not only the happy path.

## Tests

From [0022](documentation/decisions/0022-tests-with-every-change.md):

- Every behavior change adds or updates a Vitest test, which runs inside workerd against real local Durable Objects.
- A change to a user journey updates its Playwright spec.
- A change to authorization or isolation includes a test that fails if isolation breaks. Prove it can fail once (for example, make middleware trust the cookie's user id), then revert.
- Work is done when typecheck, lint, the format check, Vitest and Playwright all pass locally. CI runs the same checks on the pull request once `.github/workflows/checks.yml` exists (NL-5); until then the local checks are the only gate.
- A cold Vite dev server re-optimizes newly found dependencies on the first request and reloads the page, which flakes Playwright. When a new runtime dependency is reached only through a workspace package, add it to `optimizeDeps.include` in `applications/web/vite.config.ts` as `@narrowleaf/components > <package>`.

## Issue intake

File new work in the Narrowleaf (`NL`) Backlog. Record the observed problem or requested outcome, why it matters, and any available evidence. An issue can stand on its own or belong to a project.

During grooming, bound the work to one pull request, settle open questions in the issue, and record binary acceptance criteria, exact verification commands, and native `blocked by` relations where applicable. Use the [Narrowleaf issue template](documentation/linear-templates.md#issue-template) and apply the same [definition of ready](documentation/definition-of-ready.md) to standalone and project issues, including the approved fast path for small issues.

When more than two issues in a project share names or interfaces, merge that project's `documentation/<project>-contract.md` before drafting the issues. Have each issue cite the contract's merge commit. The Steel Thread contract applies to Steel Thread issues.

## Linear

Work is tracked in the Linear team `NL`. New issues start in Backlog and move to Ready only when they pass [the definition of ready](documentation/definition-of-ready.md) and the owner agrees ([0025](documentation/decisions/0025-definition-of-ready.md)). Groom with a direct question to the owner as each question comes up, and write the answer into the issue. Before starting a Ready issue, run its staleness check and skip it if anything blocks it.

Steel-thread issues refer to each other by letter (A, B, G1, L0 …). The map from letter to `NL` number is under "Issue letters" on the Steel thread project. Read an issue with `get_issue`: `list_issues` cuts descriptions short.

A project whose issues share names gets a contract, `documentation/<project>-contract.md`, merged before any issue is drafted. Issues cite its commit and never edit it ([0032](documentation/decisions/0032-contract-before-issues.md)).

Use the skills in `.agents/skills/`: `plan-work` to break work into a project and issues, `groom-backlog` to take issues to Ready, and `check-readiness` to check one issue or project. Deliver Ready work with `deliver-issue` (one issue) or `deliver-project` (a project's issues, then one pull request into `main`). `review-issue` runs the `stickler` agent against an issue's acceptance criteria before the pull request opens, and `retrospective` decides whether finished work earns a vault note. Report small recurring problems with `log-improvement`. The flow, the work-log events and the project status events are in [the delivery workflow](documentation/delivery-workflow.md) ([0040](documentation/decisions/0040-agents-merge-into-project-branches-and-the-owner-merges-main.md)). Use `obsidian-vault` when asked to put something in the second brain: the Narrowleaf Obsidian vault, whose path is in the untracked `CLAUDE.local.md`. Use `create-screenshot-gallery` for annotated screenshots of an issue's change, and `record-video-walkthrough` for videos of its Playwright specs running; save galleries under the worktree's ignored `tmp/screenshots/` and walkthroughs under `tmp/recordings/`, grouped by issue id.

No issue or project moves to Ready until the `junior-engineer` agent passes it ([0026](documentation/decisions/0026-junior-engineer-review-gates-ready.md)). The agent runs on Sonnet and asks whatever a smaller model would need answered to build the issue in one go. A fresh second reviewer is needed only for issues that touch authorization or isolation. The one exception is a small issue that Jev classifies as small and the owner approves: it takes the fast path, with a light checklist and a `Fast path` stamp in place of the review ([0031](documentation/decisions/0031-small-issues-take-a-fast-path-to-ready.md)).

## Git

- One branch per change. Never commit to `main`. Agent worktrees may start from whatever the main checkout has checked out, so start a branch with `git fetch origin && git checkout -B <branch> origin/main`.
- Commit only when the owner asks.
- Changes reach `main` through a pull request whose checks pass. Merging to `main` deploys to production.
- An issue with no project branches off `main` and opens its pull request against `main`. An issue in a project branches off `project/<slug>` and opens its pull request against that branch. Asking for `deliver-issue` or `deliver-project` authorizes committing on the issue branch and opening the pull request.
- **Only the owner merges into `main`.** The agent merges into `project/**` branches, and only with `pnpm run merge-into-project-branch <number>`. Never run `gh pr merge` yourself. Claude Code denies it, and this line is the only guard in Codex. The project's pull request into `main` uses a merge commit. Never push to `main` or force-push a project branch.

## Settled since the first draft

Sessions are hand-written ([0027](documentation/decisions/0027-hand-written-sessions.md)). Sign-up needs an invite code ([0028](documentation/decisions/0028-sign-up-needs-an-invite-code.md)). Recovery is a second passkey in Profile ([0029](documentation/decisions/0029-recovery-is-a-second-passkey.md)). There's no service worker yet, and offline is a banner ([0030](documentation/decisions/0030-no-service-worker-yet.md)).

## Scratch space

Use `tmp/` at the repository root for working notes, checklists and drafts that shouldn't be committed. It's ignored by Git except its README, and each worktree has its own. Don't put anything there that another worktree or a later session needs; that belongs in `documentation/`. Keep `!/tmp/` in `.gitignore`: a global ignore file that excludes `tmp/` would otherwise hide `tmp/README.md`.
