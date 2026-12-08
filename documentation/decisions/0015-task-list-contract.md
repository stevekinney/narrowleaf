# 0015. Task lists page by key, writes carry their own ids, and titles follow one set of input rules

- Date: 2026-12-08
- Status: Proposed

## Choice

**Paging.** `OwnerStore` list methods take `{ cursor, limit }` and return `{ items, nextCursor, total }`.

- The Inbox is ordered by `(created_at DESC, id)`, and Done by `(completed_at DESC, id)`. A page is the rows after the cursor in that order (keyset pagination), never an offset.
- The cursor is opaque to callers: base64 of the last row's timestamp and id. A cursor that doesn't decode is treated as no cursor.
- `total` is exact up to 1,000: `SELECT count(*) FROM (SELECT 1 FROM tasks WHERE status = ? LIMIT 1000)`. The UI shows "999+" past that.
- Timestamps are integer milliseconds set by the object, never by the client.
- Indexes: `(status, created_at DESC, id)` and `(status, completed_at DESC, id)`. These replace the single `(status, created_at)` index sketched in [0004](0004-durable-object-per-person.md).
- "Older" is a plain `GET` with `?cursor=`, so it works without JavaScript.

**Retry-safe writes.**

- **Capture:** `captureToInbox(id, title)` takes a task id chosen before the request is sent. The server renders a fresh UUID into a hidden field each time it renders the capture form, so this works without JavaScript. A successful post redirects (post, redirect, get), so the next form has a new id. The insert is `INSERT … ON CONFLICT(id) DO NOTHING`. A repeated id returns the existing task and never overwrites its title. An id that isn't a UUID is a validation error.
- **Completion:** `completeTask(id)` on a task that's already done returns success with `alreadyDone: true`. An id that isn't in this person's object returns not found (404), whether it doesn't exist or belongs to someone else.

Ids only have to be unique within one person's object, so collisions or guessing across people are impossible by construction ([0004](0004-durable-object-per-person.md)).

**Input rules for titles** (and, with an 80-grapheme cap, display names):

1. Normalize to NFC, trim, and collapse internal line breaks to single spaces.
2. Decide emptiness after removing invisible characters (U+200B, U+200C, U+FEFF, U+2060 and control characters), but store the normalized original. Never strip U+200D globally: it's the zero-width joiner inside emoji sequences.
3. Cap titles at 500 grapheme clusters, counted with `Intl.Segmenter`. The UI's counter uses the same measure.
4. Store raw text. Escape on output everywhere: React escapes by default, MCP output is plain text in JSON, and email capture converts HTML to text on arrival.
5. Render titles with `dir="auto"` so right-to-left text displays correctly.

An empty or too-long title is a 422 with a field error ([0016](0016-error-contract-and-request-ids.md)), and the form keeps what was typed.

## Why

- **Keyset paging:** MCP calls and, later, sync insert rows at the top of a list while someone is paging through it. Offsets would then skip or repeat rows; a key-based cursor doesn't.
- **Ids chosen before sending:** a double submit, a network retry or a resubmission after signing in again can't create a duplicate. That also makes every write safe to retry automatically ([0016](0016-error-contract-and-request-ids.md), [0017](0017-additive-transactional-schema-migrations.md)).
- **Grapheme counting:** counting UTF-16 code units would make an emoji count as several characters on one side and one on the other.

## Costs

The capture form must always carry a fresh id, and every caller (route, MCP tool, later email capture) must supply one. Counting graphemes costs more than `string.length`, which doesn't matter at 500 characters.

## Where it applies

`OwnerStore` list and write methods, the Inbox and Done routes and their forms, the shared input-normalization module, and later the MCP tools and email capture.

## Reopen when

A list needs an order that isn't a timestamp, such as manual ordering within a project, or exact counts above 1,000 become something people need.
