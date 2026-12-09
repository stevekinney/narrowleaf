# 0004. Each person's data lives in their own SQLite Durable Object

- Date: 2026-12-08
- Status: Accepted

## Choice

- **`User`**: one SQLite-backed Durable Object per person, named by user id. It holds that person's profile, passkeys, sessions and tasks. No table in it has an owner column: the object is the owner.
- **`Directory`**: one object that maps sign-in identities `(provider, subject)` to user ids and holds short-lived sign-in attempts. Only sign-in touches it.
- **Sessions**: the session cookie (`__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`) carries the user id and 32 random bytes. Root middleware gets the person's object by that id; the object compares the secret's SHA-256 with an unexpired, unrevoked session. Only then does the owner id and the object stub go on the router context.
- **The authorization rule**: only middleware (and later the MCP token check) calls `getByName` on the owner namespace. Routes and tools use the stub from context and never pick an object from a URL, form field or header. Someone else's task id isn't in your object, so it returns 404.

The application class is now `User`. Wrangler still binds the object through `OWNER_STORE`. The Worker exports it under the registered name `OwnerStore` to keep existing Cloudflare namespaces and local workerd objects addressable. Keep `OwnerStore` in Wrangler's `class_name` and original `v1` migration, and continue deriving object IDs from the same user IDs. The rename needs no SQLite schema migration or data copy.

The production registration now follows [0038](0038-rename-the-production-user-durable-object.md).

## Why

Isolation is structural: someone else's rows aren't in the database you can reach, so there's no owner filter to forget. Each object runs near its person, everything one person has is still in one SQLite database for joins, and the same object can later serve WebSockets for live sync.

Turned down: one D1 database with every query filtered by owner. It allows SQL across people, but isolation depends on every query remembering the filter.

## Costs

No SQL across people: admin views and reports need their own path, such as D1 fed from the objects. Schema changes apply per object, on first touch after a deploy. Version preview URLs on the production Worker would share production's objects, so preview runs as its own Worker environment.

## Where it applies

Every read and write of a person's data, `packages/storage/source/user.ts`, `packages/storage/source/directory.ts`, the session middleware, and the `durable_objects` bindings and `new_sqlite_classes` migration in `wrangler.jsonc`.

## Reopen when

Something needs SQL across people that can't be fed from the objects; or a per-object schema change can't be rehearsed on a copy of real objects; or the isolation tests can't be made to fail against a middleware that trusts the cookie's user id without checking the secret.
