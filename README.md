# Narrowleaf

Narrowleaf is a personal Getting Things Done application. Capture what's on your mind in the Inbox, clarify what needs to happen next, and mark work done as you go.

## Get started locally

Use Node.js 24 or later and the pnpm version pinned in `package.json`. Check with `pnpm --version`. If you need to install the pinned version, run `npm install --global pnpm@12.26.0`. [Node.js downloads](https://nodejs.org/en/download) · [pnpm installation](https://pnpm.io/installation#using-npm)

From the repository root, install dependencies, copy the example variables, and start the development server.

```sh
pnpm install --frozen-lockfile
cp applications/web/.dev.vars.example applications/web/.dev.vars
pnpm run dev
```

Open the URL printed by the server. The example variables let you use the app as `dev-alex` without setting up a passkey. Each worktree has its own development port and local data. [Development user](documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md) · [Per-worktree local state](documentation/decisions/0008-per-worktree-local-state.md)

### Work on several branches at once

Each checkout gets a stable HTTPS address named after its branch, so `steve/move-seed-fixtures` is `https://steve-move-seed-fixtures.narrowleaf.localhost`, and its Playwright servers never collide with another checkout's. [Worktrunk](https://worktrunk.dev) (`wt`) creates the checkout and installs dependencies, and [Portless](https://github.com/vercel-labs/portless) puts the name in front of the dev server. [Naming local addresses](documentation/decisions/0041-name-local-addresses-from-the-branch.md)

```sh
wt switch --create steve/move-seed-fixtures     # installs, copies .dev.vars, generates types
node scripts/worktree-dev.ts start --wait       # runs the dev server as a Pueue task
node scripts/worktree-dev.ts status             # stopped, starting, ready, failed, unavailable
node scripts/worktree-dev.ts stop               # also runs before `wt remove`
```

One-time setup on each machine: install [Worktrunk](https://worktrunk.dev), [Pueue](https://github.com/Nukesor/pueue) and start its daemon (`pueued -d`), approve the project hooks the first time `wt` asks, and run `pnpm exec portless trust` so your browser trusts the local certificate (it asks for your password). Without Portless, `pnpm run dev` still serves `http://localhost:<port>`. Playwright uses loopback ports when `CI` is set or `PORTLESS=0`.

### Work with local data

- Run `pnpm run seed` while the development server is running to add 25 sample tasks to the configured development user's Inbox. Each run adds another 25.
- Open `/sign-in/development` to sign in under a second name and try the app with a different user's data. Signing out pauses the automatic development sign-in.
- Stop the development server before running `pnpm run database:reset`. It deletes the saved development data for this worktree.

## Run checks

Run these commands from the repository root.

| Command                 | What it does                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm run format:check` | Checks formatting. Use `pnpm run format` to apply formatting across the repository.       |
| `pnpm run lint`         | Checks file names and runs [ESLint](https://eslint.org/).                                 |
| `pnpm run typecheck`    | Generates application types and checks the workspace and test code.                       |
| `pnpm run test`         | Runs [Vitest](https://vitest.dev/), including Worker tests against local Durable Objects. |
| `pnpm run build`        | Builds the Worker and its static assets.                                                  |

Run `pnpm exec playwright install chromium` once before running browser tests. Use `pnpm run test:end-to-end tests/capture.spec.ts` to check the capture journey. The full suite runs with `pnpm run test:end-to-end` in CI. Playwright starts its own servers and uses fresh storage for each run. [Test stack](documentation/decisions/0009-test-stack.md) · [Checks workflow](.github/workflows/checks.yml) · [Playwright documentation](https://playwright.dev/docs/intro)

## Deploy to Cloudflare

After installing dependencies, sign in to the Cloudflare account you want to deploy to. The release command builds the production environment and publishes it using the repository's copy of Wrangler. [Wrangler documentation](https://developers.cloudflare.com/workers/wrangler/)

```sh
pnpm run cloudflare:login
pnpm run release
```

Open the URL Wrangler prints. The deployment includes the web app and its SQLite Durable Objects. To enable account creation on a fresh deployment, run `pnpm run set-invite-code` and enter your invite code at the hidden prompt. [Cloudflare Durable Objects documentation](https://developers.cloudflare.com/durable-objects/)

These commands deploy a separate preview with its own data and set its invite code.

```sh
pnpm run deploy:preview
pnpm run set-invite-code --preview
```

Pushes to `main` run the checks and then deploy to production through GitHub Actions. For a fork or a new deployment account, configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as secrets in the `production` environment. [Deploy workflow](.github/workflows/deploy.yml) · [GitHub Actions environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

## Import the Narrowleaf Linear snapshot

Choose a snapshot, set `LINEAR_API_KEY` for your destination workspace, and run `bun run import:issues <path-to-file>`. The importer asks for a destination team and shows what it will create before you confirm. [Available snapshots and import instructions](.linear/README.md)

## How work moves from request to production

Work enters Linear's Backlog, is groomed until it is Ready, and is then built, checked against its issue and merged. The agent merges into project branches, and only the owner merges into `main`. The rules are in [the delivery workflow](documentation/delivery-workflow.md) and [the definition of ready](documentation/definition-of-ready.md).

### Intake to Ready

```mermaid
flowchart TD
  intake["Intake<br/>owner's request"] --> plan["plan-work<br/>contract, project, issues"]
  intake -.->|"a single issue"| backlog
  plan --> backlog[("Backlog<br/>Linear")]
  backlog --> groom["groom-backlog<br/>research, ask the owner"]
  groom --> classify{"Classify size<br/>Jev proposes"}
  classify -->|"fast"| fast["Fast path<br/>owner approves"]
  classify -->|"full"| junior{{"Junior engineer<br/>up to 5 rounds"}}
  junior -->|"questions answered in the issue"| junior
  fast --> ready(["Ready<br/>the owner says so"])
  junior -->|"passes"| ready

  classDef skill fill:#eeedfe,stroke:#534ab7,color:#3c3489
  classDef gate fill:#e1f5ee,stroke:#0f6e56,color:#085041
  classDef state fill:#f1efe8,stroke:#5f5e5a,color:#444441
  class plan,groom,classify,fast skill
  class junior gate
  class intake,backlog,ready state
```

### Ready to live

```mermaid
flowchart TD
  ready(["Ready"]) --> pickup["Pickup check<br/>blocked? stale?"]
  pickup --> build["Build<br/>branch, tests, checks"]
  build --> stickler{{"Stickler<br/>max 3 rounds"}}
  stickler -->|"departures"| build
  stickler -->|"conforms"| pr["Pull request<br/>checks must pass"]
  build -.->|"fast path skips Stickler"| pr
  pr -->|"in a project"| agent["Agent merges<br/>into project branch"]
  agent --> done["All issues Done<br/>open PR to main"]
  done --> owner{{"Owner merges<br/>into main"}}
  pr -->|"no project"| owner
  owner --> live(["Live<br/>deploys on merge"])
  owner -.->|"projects only"| retro["Retrospective<br/>if warranted"]

  classDef skill fill:#eeedfe,stroke:#534ab7,color:#3c3489
  classDef gate fill:#e1f5ee,stroke:#0f6e56,color:#085041
  classDef state fill:#f1efe8,stroke:#5f5e5a,color:#444441
  class pickup,build,agent,done,retro skill
  class stickler,owner gate
  class ready,pr,live state
```

## Find your way around

The application runs on one Cloudflare Worker. React Router renders the web app, and each person's data lives in their own SQLite Durable Object. [Worker architecture](documentation/decisions/0002-react-router-on-one-cloudflare-worker.md) · [Storage architecture](documentation/decisions/0004-durable-object-per-person.md) · [React Router documentation](https://reactrouter.com/)

| Path                                           | What lives there                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| [`applications/web/`](applications/web/)       | Routes, authentication, the Worker entry point, and deployment configuration. |
| [`packages/domain/`](packages/domain/)         | Task rules and shared types.                                                  |
| [`packages/storage/`](packages/storage/)       | Durable Object classes, queries, and schema migrations.                       |
| [`packages/components/`](packages/components/) | Shared interface components.                                                  |
| [`tests/`](tests/)                             | Playwright specs. Vitest tests live alongside the code they cover.            |
| [`scripts/`](scripts/)                         | Development and repository commands.                                          |

Start with the documentation index for project conventions, architecture decisions, and how work is tracked. [Documentation index](documentation/README.md) · [Contributor instructions](AGENTS.md)
