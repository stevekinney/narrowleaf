# 0028. Creating an account needs an invite code

- Date: 2026-12-08
- Status: Accepted

## Choice

- Create account has an "Invite code" field next to the display name.
- The code is a Worker secret, `NARROWLEAF_INVITE_CODE`. The submitted code is compared with it in constant time, after trimming.
- A missing or wrong code is a 422 with a field error on `inviteCode` ([0016](0016-error-contract-and-request-ids.md)). The form keeps the display name, and nothing is created: no user, no `OwnerStore` and no identity.
- The code is checked at both ends of the passkey ceremony. `start` checks it before issuing a challenge, and `finish` checks it again before creating the user, because `finish` is a separate request.
- If the secret isn't set, sign-up is closed: every attempt fails with the same field error.
- The per-IP sign-up rate limit from [0016](0016-error-contract-and-request-ids.md) still applies.
- Locally, `.dev.vars.example` sets a known code.

## Why

Every account creates a Durable Object. Open sign-up would let anyone on the internet create them. One shared code is the smallest gate that still lets the owner invite people.

Turned down:

- **Open sign-up with only a rate limit:** anyone can create objects.
- **Closed after the first account:** nobody else can try it without a deploy.

## Costs

- One code shared by everyone. Changing it means changing the secret, and anyone with the old code is locked out of signing up.
- There are no per-person invites and no record of who used which code.

## Where it applies

Create account, the passkey provider's sign-up path, `wrangler.jsonc` secrets, `.dev.vars.example`.

## Reopen when

More than a handful of people need invites, or a code leaks and rotating it becomes routine.
