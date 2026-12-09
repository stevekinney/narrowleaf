# 0039. Production registers the Durable Object as User

- Date: 2026-12-09
- Status: Accepted

## Choice

The production environment keeps the Worker name `narrowleaf` and the binding name `OWNER_STORE`. Wrangler applies `v2` with `renamed_classes` from `OwnerStore` to `User` to preserve the existing namespace, object IDs, and SQLite data. Keep the applied `v1` migration in the history. This changes the production registration described in [0004](0004-durable-object-per-person.md).

`pnpm run release` selects the production environment at build time. The default local, preview, and end-to-end configurations still register `OwnerStore`. Both Worker exports refer to the same implementation. `Directory` and the SQLite schema stay the same in every environment.

## Why

Cloudflare can rename a deployed namespace in place. Local workerd derives its storage identity from the Worker and class names. Keeping the local registration preserves each checkout's existing data without a local migration. [Cloudflare rename migrations](https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/#rename-migration)

## Costs

Cloudflare blocks version rollback across a Durable Object lifecycle change. If the application needs a code rollback, redeploy the previous application behavior with the new production registration and both migration tags. Compare the production namespace ID, object ID, and an existing verification task before and after the deployment. [Cloudflare rollback constraints](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/#bindings)

## Where it applies

`applications/web/wrangler.jsonc`, the Worker exports, the production release command, and the deploy workflow.

## Reopen when

The local runtime can rename a Durable Object class while preserving both the existing object IDs and the persisted data through the standard development command.
