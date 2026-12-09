# 0033. Keep captures and authored next actions as separate linked records

- Date: 2026-12-09
- Status: Accepted

## Choice

The first workshop upgrade adds an empty `next_actions` table to each OwnerStore. It leaves all existing task rows and timestamps intact. The new table has a text primary key `id`, a required unique `source_task_id` referencing `tasks(id)`, a required `title`, required integer `created_at` and `version`, and nullable integer `completed_at`.

One open capture can produce one authored next action. The action uses the source capture UUID so retries return the same action. The write stores the link and advances the owner change version in one transaction. The source text is preserved. Linked captures are excluded from the Inbox and from the ordinary task branch of Done. Both Done row types use the existing completion timestamp and ID cursor, and a completed action exposes the original text in an `Original capture` disclosure. A stale Inbox completion for a linked source follows the existing not-found behavior.

## Why

Separating source and authored text preserves what the person originally captured. The additive first upgrade can be verified against existing data before the new journey is enabled.

## Costs

Inbox queries check the source link, and Done merges two sets of completed records. The first upgrade includes the migration failure alert from [0017](0017-additive-transactional-schema-migrations.md), delivered to the Cloudflare account email.

## Where it applies

OwnerStore migrations and task operations, Inbox, Clarify, Focus and Done. The workshop implementation is tracked in NL-54 and NL-58.

## Reopen when

A capture is allowed to produce several actions or one action is allowed to retain several sources.
