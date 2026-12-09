# 0017. Each object's schema changes run in a transaction, only add, and survive a rollback of the Worker

- Date: 2026-12-08
- Status: Accepted

## Choice

This extends [0006](0006-sql-without-an-orm.md), which says each object applies an ordered list of SQL statements in its constructor.

- **One transaction per step.** Each migration step and the version bump that records it run together in one `ctx.storage.transactionSync`. A failed step rolls back completely, and the object's schema version stays where it was.
- **Automatic retry.** A constructor that throws fails that request with a 500 and is tried again on the object's next request. A step that only failed because of something temporary heals itself.
- **Additive and forward-only.** A deploy may add tables, columns and indexes. It never renames or drops what the previous deploy's code reads. Removing something happens in a later deploy, once no deployed code uses it (expand, then contract). This keeps `wrangler rollback` to the previous Worker version safe against the newer schema.
- **No down migrations.** The way back from a bad step is a fixed forward step in a new deploy.
- **Logged and alerted.** A failed step logs a structured `migration_failed` event with the class, the step number and the request id ([0016](0016-error-contract-and-request-ids.md)), and Workers Logs can be searched for it. The alert on that event is deferred: it's built with the first schema change after the steel thread, since the steel thread's first migration runs on objects that start empty.
- **Rehearsed.** A test applies every step to an empty object, and to an object populated at the previous schema version.

## Why

A schema change runs separately in every person's object, the first time it's touched after a deploy, not once in a deploy step. A step that half-applies leaves that person's object broken on every request. A step that drops what the previous code reads makes rolling back the Worker break everyone.

## Costs

Removing a column takes two deploys. Old columns linger until the contract step ships.

## Where it applies

`workers/migrations.ts`, each Durable Object class's constructor, and the migration tests.

## Reopen when

A change can't be expressed as additive steps, such as reshaping tasks into projects, and needs a backfill across many objects. A backfill needs its own record.
