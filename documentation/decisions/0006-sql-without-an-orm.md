# 0006. Queries are plain SQL on Durable Object storage, with no ORM

- Date: 2026-12-08
- Status: Accepted

## Choice

Each object's RPC methods run `this.ctx.storage.sql.exec()` and map results to small typed row interfaces. Schema changes are an ordered list of SQL statements per object class. Each object applies the pending ones in its constructor under `blockConcurrencyWhile`, tracked by a version row.

## Why

The first slice has six tables and a handful of queries. Drizzle would add typed results and generated migrations, at the cost of a dependency, its own configuration file, a second migration story, and query builders that hide the SQL. Plain SQL keeps every query readable in review.

## Costs

Row types are written by hand and can drift from the schema; tests catch that.

## Where it applies

`workers/owner-store.ts`, `workers/directory.ts`, `workers/migrations.ts`.

## Reopen when

Projects, contexts, waiting-for and their joins multiply the queries enough that hand-written row types become a regular source of bugs. Drizzle has a Durable Object SQLite driver if we get there.
