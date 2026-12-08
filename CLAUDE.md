# Narrowleaf

A personal Getting Things Done application: React Router 8 on one Cloudflare Worker, with each person's data in their own SQLite Durable Object. Nothing is scaffolded yet.

## Check the decision records before planning

Before you plan, scope or start any non-trivial work, including in plan mode and before writing an issue or a scope document:

1. Read `docs/decisions/README.md` and open every record whose "Where it applies" touches the work.
2. In the plan, name the records it relies on.
3. If the plan conflicts with an accepted record, or trips a record's "Reopen when" line, stop and tell the user which record and why. Don't work around it quietly. The way forward is to change the plan, or to draft a superseding record for the user to accept.
4. If the work makes a new architectural choice (a library, a boundary, a storage shape, a testing rule), add a record in the same change, using `docs/decisions/template.md`, and update the index.

## Scratch space

Use `tmp/` at the repository root for working notes, checklists and drafts that shouldn't be committed. It's ignored by Git except its README, and each worktree has its own. Don't put anything there that another worktree or a later session needs; that belongs in `docs/`.
