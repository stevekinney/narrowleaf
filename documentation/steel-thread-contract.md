# Steel thread contract

The names every steel-thread issue shares: files, routes, tables, `OwnerStore` and `Directory` methods, bindings, scripts and test setup. Each issue in the Linear project "Steel thread" builds part of this. When an issue's work needs a name that isn't here, add it here in the same pull request.

The decision records are the reasons. This file is the shape. If the two disagree, the record wins and this file is fixed.

## Packages and files

| Path                                                          | Holds                                                                                                                                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `applications/web/package.json`                               | `@narrowleaf/web`; depends on `@narrowleaf/domain`, `@narrowleaf/storage`, `@narrowleaf/components`                                                                                                                 |
| `applications/web/vite.config.ts`                             | `@cloudflare/vite-plugin`, `@react-router/dev/vite`, `@tailwindcss/vite`; port from `scripts/ports.ts`                                                                                                              |
| `applications/web/react-router.config.ts`                     | `appDirectory: "application"`, `ssr: true`; React Router 8 has no `future` flags to set                                                                                                                             |
| `applications/web/wrangler.jsonc`                             | Worker name, bindings and environments (see [Bindings](#bindings-and-environments))                                                                                                                                 |
| `applications/web/workers/application.ts`                     | The Worker entry: one `fetch` export, and re-exports of `OwnerStore` and `Directory`                                                                                                                                |
| `applications/web/application/root.tsx`                       | Document shell, root middleware list, root loader (request id), root `ErrorBoundary`                                                                                                                                |
| `applications/web/application/routes.ts`                      | Every route, declared with `index()` and `route()` from `@react-router/dev/routes` (no file-system routing)                                                                                                         |
| `applications/web/application/application.css`                | Tailwind 4 import and the theme roles                                                                                                                                                                               |
| `applications/web/application/routes/`                        | One kebab-case module per route (see [Routes](#routes))                                                                                                                                                             |
| `applications/web/application/library/context.ts`             | Router context keys made with `createContext`: `cloudflareContext` (`{ environment, executionContext }`, set by the Worker entry), `requestIdContext`, `ownerIdContext`, `ownerStoreContext`, `sessionEndedContext` |
| `applications/web/application/library/middleware/`            | `request-id.ts`, `development-guard.ts`, `origin-check.ts`, `session.ts`                                                                                                                                            |
| `applications/web/application/library/responses.ts`           | The error-contract helpers ([0016](decisions/0016-error-contract-and-request-ids.md))                                                                                                                               |
| `applications/web/application/library/durable-object-call.ts` | The timeout-and-retry wrapper for every call into a Durable Object                                                                                                                                                  |
| `applications/web/application/library/return-path.ts`         | `safeReturnPath(value, requestUrl)`                                                                                                                                                                                 |
| `applications/web/application/library/authentication/`        | `sign-in.ts` (shared code after `finish`), `session-cookie.ts`, `invite-code.ts`, `providers/passkey.ts`, `providers/development.ts`, `passkey-names.json`                                                          |
| `applications/web/application/components/`                    | Application-specific composed components (header, account menu, banners, task rows)                                                                                                                                 |
| `packages/domain/source/`                                     | `normalize-title.ts`, `normalize-display-name.ts`, `task.ts`, `cursor.ts`, `format-task-time.ts`, `group-by-day.ts`                                                                                                 |
| `packages/storage/source/`                                    | `owner-store.ts`, `directory.ts`, `migrations.ts`, `owner-store-migrations.ts`, `directory-migrations.ts`                                                                                                           |
| `packages/components/`                                        | `components.json` (shadcn, style `base-nova`), `source/ui/button.tsx`, `source/ui/input.tsx`, `source/ui/label.tsx`, `source/library/class-names.ts`                                                                |
| `scripts/ports.ts`, `scripts/dev.ts`                          | Port derivation ([Ports](#ports)) and the `dev` script                                                                                                                                                              |
| `scripts/seed.ts`, `scripts/reset-database.ts`                | `pnpm run seed` and `pnpm run database:reset`                                                                                                                                                                       |
| `tests/`                                                      | Playwright specs; `tests/support/` holds helpers                                                                                                                                                                    |
| `playwright.config.ts`, `vitest.config.ts`                    | At the repository root ([0023](decisions/0023-pnpm-workspace.md))                                                                                                                                                   |

Every third-party dependency of a workspace package is an exact version in the `catalog` in `pnpm-workspace.yaml` and is referenced with `catalog:`; workspace packages are referenced with `workspace:*` and added when first imported. Each package with source has a `typecheck` script (`tsc -p .`), and the root `typecheck` runs them all. Each package's `package.json` lists explicit subpath exports to TypeScript source, for example `"./normalize-title": "./source/normalize-title.ts"`. No index files. Vitest files sit beside the code they test as `*.test.ts`.

Some records name paths from before the workspace layout. Read them as: `workers/app.ts` → `applications/web/workers/application.ts`; `workers/owner-store.ts`, `workers/directory.ts`, `workers/migrations.ts` → `packages/storage/source/…`; `application/lib/auth/providers/dev.server.ts` → `applications/web/application/library/authentication/providers/development.ts`; `application/components/ui` → `packages/components/source/ui`.

## Routes

| URL                        | Module (`application/routes/…`) | Signed in? | Does                                                                                           |
| -------------------------- | ------------------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `/`                        | `home.tsx`                      | either     | Redirects to `/inbox` when signed in, `/sign-in` otherwise                                     |
| `/sign-in`                 | `sign-in.tsx`                   | no         | The sign-in page. A signed-in visitor is redirected to `/inbox`                                |
| `/create-account`          | `create-account.tsx`            | no         | The create-account page. A signed-in visitor is redirected to `/inbox`                         |
| `/sign-in/development`     | `development-sign-in.tsx`       | no         | Development only ([0007](decisions/0007-development-user.md)); 404 in a production build       |
| `/auth/:provider/start`    | `authentication-start.tsx`      | no         | `POST`: the provider's `start`                                                                 |
| `/auth/:provider/finish`   | `authentication-finish.tsx`     | no         | `POST`: the provider's `finish`, then shared sign-in                                           |
| `/sign-out`                | `sign-out.tsx`                  | yes        | `POST` only: revokes the session, clears the cookie, redirects to `/sign-in?notice=signed-out` |
| `/inbox`                   | `inbox.tsx`                     | yes        | Loader lists the Inbox; action handles `intent=capture` and `intent=complete`                  |
| `/inbox/done`              | `done.tsx`                      | yes        | Loader lists Done                                                                              |
| `/profile`                 | `profile.tsx`                   | yes        | Loader reads profile and passkeys; action handles `intent=rename` and `intent=remove-passkey`  |
| `/profile/passkeys/start`  | `profile-passkey-start.tsx`     | yes        | `POST`: registration options for an extra passkey                                              |
| `/profile/passkeys/finish` | `profile-passkey-finish.tsx`    | yes        | `POST`: verifies the registration and stores the passkey                                       |
| `/development/seed`        | `development-seed.tsx`          | yes        | Development only; `POST` adds the sample tasks to the signed-in person's Inbox                 |
| `*`                        | `not-found.tsx`                 | either     | The 404 page                                                                                   |

`/auth/…` keeps the URL from [0005](decisions/0005-passkeys-behind-a-provider-seam.md); only file names and identifiers follow [0011](decisions/0011-kebab-case-names-and-full-words.md).

Page titles follow [0024](decisions/0024-accessibility-target-and-checks.md): `Inbox · Narrowleaf`, `Done · Inbox · Narrowleaf`, `Profile · Narrowleaf`, `Sign in to Narrowleaf`, `Create a Narrowleaf account`, `Sign in as · Narrowleaf`, and `<the error page's h1> · Narrowleaf` for error pages.

## Request pipeline

Root middleware runs in this order, each in its own file under `library/middleware/`:

1. **`request-id.ts`**: the request id is the `cf-ray` header, or `crypto.randomUUID()` when there isn't one. It goes on context as `requestIdContext`. Its short form, shown on 500 and 503 pages, is `req ` followed by the first 12 hexadecimal characters of the id with any other characters removed, in groups of four joined by `-` (for example `req 8f3a-91c2-4be7`).
2. **`development-guard.ts`**: in a production build (`import.meta.env.DEV` is false), if `NARROWLEAF_DEV_USER` is set, every request gets the 503 page.
3. **`origin-check.ts`**: a request whose method isn't `GET` or `HEAD` must carry an `Origin` header equal to `new URL(request.url).origin`. A missing or different `Origin` is a 403 with no body.
4. **`session.ts`**: reads the session cookie and, when it verifies, puts `ownerIdContext` and `ownerStoreContext` on context. In development only, with no valid cookie, it adopts `NARROWLEAF_DEV_USER` as [0007](decisions/0007-development-user.md) says. A cookie that is present but fails to verify is cleared, and the visitor counts as signed out with `sessionEnded` set on context.

Routes that need a person call `requireOwner(context, request)` from `library/middleware/session.ts`. It returns the owner id and stub, or throws: for a document request, a redirect to `/sign-in?return=<path and query>`, adding `&notice=session-ended` when `sessionEnded` is set; for a data request (a URL ending in `.data`) or a `fetch` with `Accept: application/json`, a 401 with no body.

Only two files call `getByName` on `OWNER_STORE`: `library/middleware/session.ts` and `library/authentication/sign-in.ts`. The passkey provider and Profile's passkey routes get the stub through a function exported from `sign-in.ts`, `ownerStoreForUser(environment, userId)`, which nothing else imports. `git grep -n "OWNER_STORE.getByName"` lists only those two files.

Every call into a Durable Object goes through `callDurableObject(operation, { requestId })` in `durable-object-call.ts`: it races a 5,000 ms timeout, retries once when the error has `retryable === true` and `overloaded !== true`, and otherwise throws the 503 or 500 response from `responses.ts`. Timeouts and overloads are 503 with `Retry-After: 5`.

## Error responses

`responses.ts` exports one helper per status in [0016](decisions/0016-error-contract-and-request-ids.md): `validationFailed(fieldErrors, values)` (422, returned as action data, never thrown), `unauthorized()` (401, no body), `forbidden()` (403, no body), `notFound()` (404), `tooManyRequests(retryAfterSeconds)` (429 with `Retry-After`), `serverError()` (500) and `unavailable(retryAfterSeconds?)` (503). The 404, 429, 500 and 503 helpers throw responses that the root `ErrorBoundary` renders as the error pages. Every structured log line is one JSON object with at least `event`, `requestId` and `status`.

## Bindings and environments

`applications/web/wrangler.jsonc`:

| Name                     | Kind                          | Notes                                                                                     |
| ------------------------ | ----------------------------- | ----------------------------------------------------------------------------------------- |
| `OWNER_STORE`            | Durable Object, `OwnerStore`  | SQLite class                                                                              |
| `DIRECTORY`              | Durable Object, `Directory`   | SQLite class; one object, named `directory`                                               |
| `SIGN_IN_RATE_LIMITER`   | Rate Limiting                 | `simple: { limit: 10, period: 60 }`, keyed by `cf-connecting-ip` (or `127.0.0.1` locally) |
| `NARROWLEAF_INVITE_CODE` | Secret                        | [0028](decisions/0028-sign-up-needs-an-invite-code.md)                                    |
| `NARROWLEAF_DEV_USER`    | Local variable in `.dev.vars` | Never set on a deployed Worker                                                            |

Durable Object migrations: one entry, `{ "tag": "v1", "new_sqlite_classes": ["OwnerStore", "Directory"] }`.

Environments: the top level is production (Worker `narrowleaf`, on `workers.dev`). `env.preview` is the Worker `narrowleaf-preview`. `env.end-to-end` is used only by Playwright through `CLOUDFLARE_ENV=end-to-end` and is never deployed. Bindings aren't inherited by environments, so each environment repeats the Durable Object and rate-limit bindings; each rate limiter gets its own `namespace_id` (`"1001"` production, `"1002"` preview, `"1003"` end to end). Observability is on (`"observability": { "enabled": true }`) at the top level and in `env.preview`.

The passkey relying party id is `new URL(request.url).hostname` and the expected origin is `new URL(request.url).origin`, so each environment has its own passkeys ([0005](decisions/0005-passkeys-behind-a-provider-seam.md)).

Local variable files, in `applications/web/` beside `wrangler.jsonc`:

- `.dev.vars.example` (committed): `NARROWLEAF_DEV_USER=dev-alex` and `NARROWLEAF_INVITE_CODE=narrowleaf-local`. Copy it to `.dev.vars`.
- `.dev.vars.end-to-end` (committed, un-ignored in `.gitignore`): `NARROWLEAF_INVITE_CODE=narrowleaf-end-to-end`, and no development user. Wrangler reads it instead of `.dev.vars` when `CLOUDFLARE_ENV=end-to-end`.

## Storage

Schema changes follow [0006](decisions/0006-sql-without-an-orm.md) and [0017](decisions/0017-additive-transactional-schema-migrations.md). `migrations.ts` exports `applyMigrations(storage, steps, { className })`: it reads `schema_version`, and for each pending step runs the step's statements and the version bump inside one `storage.transactionSync`. A failed step logs `{ event: "migration_failed", className, step, requestId }` and rethrows. Each class calls it in its constructor under `ctx.blockConcurrencyWhile`.

Every timestamp is integer milliseconds since the epoch, UTC, set by the object.

### `OwnerStore` schema, step 1

```sql
CREATE TABLE schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL);
CREATE TABLE metadata (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL DEFAULT 0);
INSERT INTO metadata (id, version) VALUES (1, 0);
CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  aaguid TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('inbox', 'done')),
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  version INTEGER NOT NULL
);
CREATE INDEX tasks_inbox ON tasks (status, created_at DESC, id);
CREATE INDEX tasks_done ON tasks (status, completed_at DESC, id);
CREATE TABLE write_limit (id INTEGER PRIMARY KEY CHECK (id = 1), window_started_at INTEGER NOT NULL, count INTEGER NOT NULL);
```

`schema_version` is created by `applyMigrations` itself before step 1 if it doesn't exist, so step 1 doesn't repeat it. `credential_id` is base64url. `transports` is a JSON array of strings.

### `Directory` schema, step 1

```sql
CREATE TABLE identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_by_user ON identities (user_id);
CREATE TABLE sign_in_attempts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('sign-in', 'sign-up', 'add-passkey')),
  challenge TEXT NOT NULL,
  details TEXT NOT NULL,
  finish_tries INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
```

[0005](decisions/0005-passkeys-behind-a-provider-seam.md) calls this table `auth_attempts`; it's `sign_in_attempts` here because [0011](decisions/0011-kebab-case-names-and-full-words.md) bans abbreviations in SQL names. `details` is JSON: for `sign-up`, `{ displayName, timeZone, returnPath }`; for `sign-in`, `{ returnPath }`; for `add-passkey`, `{ userId }`. An attempt expires ten minutes after it's created, is single use (`used_at`), and allows five `finish` tries ([0016](decisions/0016-error-contract-and-request-ids.md)). The browser holds the attempt id in an `HttpOnly` cookie, `__Host-sign-in-attempt` (`sign-in-attempt` on localhost), with `Max-Age=600`.

### `OwnerStore` methods

| Method                                                 | Returns                                                                                              | Bumps version             |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| `initializeProfile({ userId, displayName, timeZone })` | nothing; a no-op when the profile row exists                                                         | no                        |
| `getProfile()`                                         | `{ userId, displayName, timeZone }` or `null`                                                        | no                        |
| `renameProfile(displayName)`                           | `{ displayName }`, or a validation result                                                            | no                        |
| `addPasskey(passkey)`                                  | nothing                                                                                              | no                        |
| `getPasskey(credentialId)`                             | the row or `null`                                                                                    | no                        |
| `recordPasskeyUse(credentialId, counter)`              | nothing; sets `counter` and `last_used_at`                                                           | no                        |
| `listPasskeys()`                                       | `{ credentialId, name, createdAt, lastUsedAt }[]`, oldest first                                      | no                        |
| `removePasskey(credentialId)`                          | `{ removed: true }`, or `{ status: 409 }` when it's the last one, or `{ status: 404 }`               | no                        |
| `createSession()`                                      | `{ sessionId, secret, expiresAt }`; 30 days, fixed ([0027](decisions/0027-hand-written-sessions.md)) | no                        |
| `verifySession(sessionId, secret)`                     | `boolean`; constant-time hash comparison, unexpired, unrevoked                                       | no                        |
| `revokeSession(sessionId)`                             | nothing                                                                                              | no                        |
| `captureToInbox(id, title)`                            | `{ task }`, or a validation result, or `{ status: 429, retryAfterSeconds }`                          | yes                       |
| `completeTask(id)`                                     | `{ task, alreadyDone }`, or `{ status: 404 }`, or `{ status: 429, retryAfterSeconds }`               | yes, unless `alreadyDone` |
| `listInbox({ cursor, limit })`                         | `{ items, nextCursor, total }` ([0015](decisions/0015-task-list-contract.md))                        | no                        |
| `listDone({ cursor, limit })`                          | `{ items, nextCursor, total }`                                                                       | no                        |
| `getVersion()`                                         | `number`                                                                                             | no                        |
| `changesSince(version)`                                | `Task[]` with `version` greater than the one given                                                   | no                        |
| `seedSampleTasks(titles)`                              | the number added; development only, called only by `/development/seed`                               | yes                       |

"Bumps version" means the write and `UPDATE metadata SET version = version + 1` run in one `transactionSync`, and the task's `version` column is set to the new value ([0018](decisions/0018-change-versions-before-sync.md)). Writes count against the per-person limit of 120 a minute in `write_limit` ([0016](decisions/0016-error-contract-and-request-ids.md)). A task is `{ id, title, status, createdAt, completedAt, version }`, typed in `packages/domain/source/task.ts`.

### `Directory` methods

| Method                                                     | Returns                                                                                                                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findUser(provider, subject)`                              | `userId` or `null`                                                                                                                                             |
| `linkIdentity(provider, subject, userId)`                  | nothing; fails if the identity already belongs to someone                                                                                                      |
| `unlinkIdentity(provider, subject, userId)`                | nothing; used when a passkey is removed                                                                                                                        |
| `createAttempt({ provider, purpose, challenge, details })` | `{ attemptId, expiresAt }`                                                                                                                                     |
| `takeAttempt(attemptId)`                                   | `{ challenge, purpose, details }`, or `{ error: "attempt_missing" }`, `{ error: "attempt_expired" }` or `{ error: "rate_limited" }`; increments `finish_tries` |
| `markAttemptUsed(attemptId)`                               | nothing                                                                                                                                                        |

User ids are `crypto.randomUUID()`, made by shared sign-in code when a `sign-up` attempt finishes.

## Input rules

`packages/domain/source/normalize-title.ts` exports `normalizeTitle(raw)` returning `{ ok: true, title }` or `{ ok: false, error: "empty" | "too-long", length }`, following [0015](decisions/0015-task-list-contract.md): NFC, trim, line breaks to single spaces, emptiness judged after removing U+200B, U+200C, U+FEFF, U+2060 and control characters (never U+200D), and at most 500 grapheme clusters counted with `Intl.Segmenter`. `graphemeLength(text)` is exported for the UI counter. `normalize-display-name.ts` does the same with an 80-grapheme cap.

## Dates

`packages/domain/source/format-task-time.ts` exports `formatTaskTime(timestamp, now, timeZone)`, returning the text after "Captured " or "Completed ":

| When, in the person's zone | Text                   |
| -------------------------- | ---------------------- |
| under a minute ago         | `just now`             |
| 1 to 59 minutes ago        | `2 min ago`            |
| earlier today              | `today at 9:12 AM`     |
| yesterday                  | `yesterday at 6:40 PM` |
| earlier this calendar year | `Dec 6 at 8:05 AM`     |
| an earlier year            | `Dec 6, 2025`          |

`group-by-day.ts` exports `groupByDay(tasks, now, timeZone)`, grouping completed tasks under `Today`, `Yesterday`, or a weekday and date such as `Saturday, December 6` (with the year added when it isn't the current year). Within the Today group a row reads `Completed at 11:00 AM`; in every other group it reads as `formatTaskTime` says. Both use `Intl.DateTimeFormat` with `en-US` and the stored zone ([0019](decisions/0019-each-person-has-a-time-zone.md)), and take `now` as an argument so tests can fix it.

## Ports

`scripts/ports.ts` exports `portsForPath(path)`, a pure function returning `{ dev, inspector, endToEnd, preview }`, and `derivePorts()`, which calls it with the real path (`fs.realpathSync`) of the folder above `scripts/`, the worktree root. The hash is FNV-1a, 32-bit, over the path's UTF-8 bytes (offset basis 2166136261, prime 16777619, multiplied with `Math.imul` and kept unsigned with `>>> 0`), and `base = 5200 + (hash % 700)`. For example, `/Users/example/narrowleaf` gives `dev=5683 inspector=9683 end-to-end=6683 preview=7683`. The dev server is `base` (5200–5899), the inspector `base + 4000`, the Playwright server `base + 1000`, and the production-build preview `base + 2000`. Every server uses `strictPort`. `node scripts/ports.ts` prints `dev=<port> inspector=<port> end-to-end=<port> preview=<port>`; with `--dev`, `--end-to-end` or `--preview` it prints only that port.

## Scripts

Root `package.json` scripts, each delegating to `@narrowleaf/web` where it runs there:

| Script                           | Does                                                                                                                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`                            | `node scripts/dev.ts`: prints `Narrowleaf dev server: http://localhost:<port>`, then runs `react-router dev` in `@narrowleaf/web`                                                                          |
| `build`                          | `react-router build` for `@narrowleaf/web`                                                                                                                                                                 |
| `typecheck`                      | `tsc -p .` for the root files, then `pnpm -r --if-present run typecheck`; the web package's runs `pnpm run generate-types && tsc -p .`, where `generate-types` is `wrangler types && react-router typegen` |
| `lint`, `format`, `format:check` | As now, except that `lint:code` runs the web package's `generate-types` before ESLint                                                                                                                      |
| `test`                           | `vitest run` across every Vitest project                                                                                                                                                                   |
| `test:end-to-end`                | `playwright test`                                                                                                                                                                                          |
| `seed`                           | `node scripts/seed.ts`: posts to `/development/seed` on the running dev server as the development user                                                                                                     |
| `database:reset`                 | `node scripts/reset-database.ts`: refuses while the dev port is in use, then deletes `applications/web/.wrangler/state`                                                                                    |
| `deploy`                         | Builds and runs `wrangler deploy` (production)                                                                                                                                                             |
| `deploy:preview`                 | Builds with `CLOUDFLARE_ENV=preview` and runs `wrangler deploy` for the preview Worker                                                                                                                     |

## Tests

- **Vitest** runs inside workerd with `@cloudflare/vitest-plugin` ([0009](decisions/0009-test-stack.md)). The root `vitest.config.ts` defines one project per package that has tests. Durable Object tests use `runInDurableObject` to read tables.
- **Playwright** runs against a dev server it starts itself on the Playwright port, with `CLOUDFLARE_ENV=end-to-end` and a fresh state directory `applications/web/.wrangler/e2e-<run id>` passed to the Vite plugin's `persistState`, deleted in global teardown ([0008](decisions/0008-per-worktree-local-state.md)). No development user is adopted there, so signed-out behavior is real.
- `tests/support/sign-in.ts` exports `signInAs(page, name)`, which uses `/sign-in/development`. `tests/support/accessibility.ts` exports `expectNoSeriousViolations(page)`, which runs `@axe-core/playwright` and fails on any serious or critical violation ([0024](decisions/0024-accessibility-target-and-checks.md)). Every spec calls it on every page it visits.
- Playwright runs in Chromium only. The phone layouts are checked at a 390 × 844 viewport and the narrow case at 320 × 640.
