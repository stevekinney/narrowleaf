# 0038. Worktrunk, Portless, and Pueue compose the local worktree lifecycle

- Date: 2026-12-09
- Status: Superseded by 0041

## Choice

Worktrunk sets up and removes the checkouts it owns. Portless gives a running checkout a named HTTPS origin using its checkout name and a hash of its canonical path. Pueue runs the Portless-wrapped dev command on request and owns the task status and logs. The Claude Code mod reads that state and offers checkout-scoped controls from the Local tab. Its delivery tabs read evidence from Linear, GitHub, and Cloudflare.

Worktrunk stops the matching process before it removes one of its checkouts. For a checkout created through Desktop or raw Git, use explicit Stop before native removal. The existing checkout-local state, derived dev port, and test isolation follow [0008](0008-per-worktree-local-state.md). Named HTTPS readiness requires a verified route and the expected sign-in document. Passkey and capture evidence is recorded separately.

## Why

Two checkouts should be runnable at once without sharing application state, browser identity, or process control. Each operation can be exercised at the terminal and taught before the mod puts it behind a button. Keeping the checkout path stable also lets a worktree keep its HTTPS origin across branch switches.

## Costs

Named HTTPS uses a local certificate trust setup. Task and route lookup must confirm the checkout before offering controls. Native Desktop or Git removal requires stopping the task first.

## Where it applies

`.config/wt.toml`, worktree development scripts, the Claude Code worktree mod, and the [worktree delivery contract](../worktree-delivery-contract.md).

## Reopen when

A supported worktree removal can no longer stop its task safely, two checkouts can claim the same route, or named HTTPS fails to preserve Narrowleaf’s existing passkey or write-origin behavior.
