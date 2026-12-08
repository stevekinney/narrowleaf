# 0001. Architecture decisions are recorded in this folder and checked before planning

- Date: 2026-12-08
- Status: Accepted

## Choice

Every architectural choice gets a numbered record in `documentation/decisions/`, listed in its index. Anyone planning or scoping work, a person or an agent, reads the index first and checks the plan against the accepted records. A plan that conflicts with one either changes or comes with a new record that supersedes it.

## Why

Work happens across several worktrees and agent sessions at once. A decision that lives only in a conversation gets made again, differently, in the next one. A short record with a tripwire ("Reopen when") is cheap to read before planning and cheap to supersede.

## Costs

Someone has to write the record when a choice is made, in the same change.

## Where it applies

All planning and scoping, and any change that introduces a library, a boundary, a storage shape or a testing rule. `CLAUDE.md` and `AGENTS.md` point here.

## Reopen when

Records go stale without anyone noticing: a plan follows a record that the code no longer matches.
