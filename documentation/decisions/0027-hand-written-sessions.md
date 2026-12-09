# 0027. Sessions are hand-written and live in each person's own object

- Date: 2026-12-08
- Status: Accepted

## Choice

There is no authentication library. Sessions follow [0004](0004-durable-object-per-person.md):

- **Storage.** Each `OwnerStore` has a `sessions` table: `id`, `secret_hash` (the SHA-256 of the 32 raw random bytes), `created_at`, `expires_at` and `revoked_at`.
- **Lifetime.** A session lasts 30 days from sign-in. It doesn't slide.
- **Cookie.** The cookie is `__Host-session` and holds `<user id>.<session id>.<secret>`. Only the secret is encoded: the 32 random bytes as unpadded base64url, 43 characters. The user id and session id are UUIDs, which contain no `.`. It is `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/`. Locally, over `http://localhost`, it's named `session` and isn't `Secure`, because browsers refuse `__Host-` cookies without HTTPS.
- **Checking a session.** Root middleware parses the cookie and first asks the `Directory` whether the user id exists (`hasUser`). If it doesn't, the session is invalid and no `OwnerStore` is opened, so a forged user id never creates an object. Otherwise it gets the person's `OwnerStore` by the user id. It calls `verifySession(sessionId, secret)`, which compares hashes in constant time and checks the expiry and the revocation.
- **Sign-out** revokes the session row and clears the cookie.
- **Creating a session.** `createSession()` on the person's object returns the cookie value. Shared sign-in code calls it after a provider's `finish` ([0005](0005-passkeys-behind-a-provider-seam.md)).

Amended 2026-12-08: the cookie's encoding is specified above, and the `Directory` check comes before any `OwnerStore` is opened.

## Why

Better Auth and similar libraries expect one shared database of users and sessions, which would undo per-person isolation. What's needed is a table, a hash and a cookie: a couple of hundred lines that are easy to read in review.

Turned down: an auth library adapted to one database per person. The adapter would be more code than the sessions themselves.

## Costs

Session rules (expiry, revocation, cookie flags) are ours to get right and to test. There's no "sign out everywhere" until someone builds it, though it's one query.

## Where it applies

The session middleware, `packages/storage` (`OwnerStore` sessions), the shared sign-in code and sign-out.

## Reopen when

We need something a library gives for free and that would take more than a day to build, such as WebAuthn-plus-OAuth account linking flows beyond [0005](0005-passkeys-behind-a-provider-seam.md)'s seam.
