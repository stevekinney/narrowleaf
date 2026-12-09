# 0016. Every route action answers errors the same way, with a request id that matches the logs

- Date: 2026-12-08
- Status: Superseded by 0035

## Choice

**Statuses.** Route actions, loaders and later MCP tools map failures to one set of statuses:

| Status | When                                                                                                     | What the client gets                                                                                                                          |
| ------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 422    | Validation failed                                                                                        | Field errors keyed by field name, and the submitted values so the form keeps them                                                             |
| 401    | No session, or it expired or was revoked                                                                 | A document request, or a GET data request, redirects to `/sign-in?return=<path>`; a fetcher action gets 401 with `{ error: "session-ended" }` |
| 403    | A write whose `Origin` isn't the application's own                                                       | A document request gets the 403 error page; a data or fetcher request gets no body                                                            |
| 404    | Not found, or not this person's                                                                          | The same response either way, so ids reveal nothing                                                                                           |
| 429    | A rate limit was hit                                                                                     | A `Retry-After` header                                                                                                                        |
| 500    | An unexpected error                                                                                      | An error page showing the request id                                                                                                          |
| 503    | A Durable Object call timed out or was overloaded, or the [0007](0007-development-user.md) guard refused | An error page showing the request id, and `Retry-After` when retrying makes sense                                                             |

**Shared helpers.** The helpers in `responses.ts` take the router context and return `data({ requestId }, { status, headers })`. They return and never throw, and callers write `throw notFound(context)`. They don't log: the Worker entry logs `request_finished` for every request, and `handleError` logs `request_failed` for an unexpected throw. A data request is one whose URL path ends in `.data` or whose `Accept` includes `application/json`. When middleware short-circuits (403, 503), a document request throws the helper so the error boundary renders the page, and a data request gets `new Response(null, { status })`. Expected failures in actions that serve fetchers (422, 429, 404 on complete, 401) are returned as `data({ error: <code> }, { status })` so the page keeps the person's work.

Amended 2026-12-08: the helpers return `data(...)` and callers throw it; the helpers don't log; the data-request rule above; the 401 row.

Amended 2026-12-08: React Router's built-in action-origin check is turned off with `allowedActionOrigins: ["**"]`; the `originCheck` middleware is the one origin check, and it returns the 403 from this contract.

Amended 2026-12-08: the development sign-in provider (local only) answers a bad display name with a 303 back to its form instead of 422, and is exempt from the sign-in rate limiter.

**Request ids.** In production the request id is Cloudflare's Ray ID, from the `cf-ray` request header. Locally, where there's no Ray ID, it's a generated UUID. Middleware puts it on the router context. Every structured log line carries it, and 500 and 503 responses show a short form of it. Confirm when observability is set up that Workers Logs can be searched by it.

**Rate limits.**

- Per IP address, for sign-in and sign-up: the Workers Rate Limiting binding, 10 requests a minute.
- Per sign-in attempt: a counter on the attempt's row in the Directory's `auth_attempts` table, 5 `finish` tries per attempt.
- Per person, for writes: a counter in that person's `OwnerStore`, which the MCP server will need anyway, 120 writes a minute.

**Retries and timeouts.**

- Every call into a Durable Object races a timeout of about five seconds. A timeout becomes a 503.
- A call that fails with an error whose `retryable` flag is true and whose `overloaded` flag is false is retried once. Anything else becomes a 503 (overloaded) or a 500.
- Retrying a write is safe because writes carry their own ids ([0015](0015-task-list-contract.md)). A write that timed out may still have committed; the retry then finds it.

**Sign-in errors.** `finish` returns a code the page can act on: `attempt_expired`, `attempt_missing` (already used, or no attempt cookie), `unknown_credential`, `verification_failed` or `rate_limited`. In the browser, WebAuthn throws `NotAllowedError` both when the prompt is cancelled and when there's no passkey for this host. It does this on purpose, for privacy, so the page shows one message for both. It adds a hint that passkeys made on preview don't work in production ([0005](0005-passkeys-behind-a-provider-seam.md)). A browser without `PublicKeyCredential` is told that passkeys need a browser that supports them. With JavaScript off, a `<noscript>` message asks the person to turn JavaScript on, since the passkey prompt needs it. These are two different messages, as the sign-in mockups show.

**Return paths.** A `return` path is used only if it starts with a single `/` (not `//` and not `/\`) and resolves to the application's own origin. Otherwise it's silently replaced with `/inbox`.

## Why

The UI designs a distinct state for each of these. One contract means routes, the MCP server and the tests all agree on what each failure looks like. A request id that matches the logs turns "it broke" into one search.

## Costs

Every route has to go through the shared helpers that produce these responses. A route that throws its own ad hoc error breaks the contract quietly; the tests check each status once.

## Where it applies

Root middleware, the shared response helpers, every route action and loader, the sign-in routes and providers, the Directory, and later the MCP handler.

## Reopen when

A client needs machine-readable error bodies beyond field errors, such as the MCP server needing structured error codes. At that point, extend the contract here rather than inventing a second one.
