# 0029. Account recovery is a second passkey, managed in Profile

- Date: 2026-12-08
- Status: Accepted

## Choice

- Profile lists the person's passkeys, adds another, and removes any but the last.
- Removing the last passkey is refused in the interface (the button is disabled) and in `OwnerStore`, which returns 409.
- Adding a passkey runs a WebAuthn registration while signed in. The new credential becomes another `(passkey, credential id)` identity in the `Directory`, for the same user ([0005](0005-passkeys-behind-a-provider-seam.md)).
- Someone who loses every passkey has no way back in. Synced passkeys (iCloud Keychain, Google Password Manager) make that rare.

## Why

Synced passkeys and a second key cover the common cases without new screens. The Profile mockup already designs this flow.

Turned down:

- **Recovery codes at sign-up:** safer, but more screens and more to store, for a rare case.
- **No Profile:** losing one device would lose the account.

## Costs

Losing every passkey loses the account and its data. The owner can't recover it without a manual operation on the Durable Object.

## Where it applies

Profile, `OwnerStore` passkey methods, the `Directory`, the passkey provider.

## Reopen when

Anyone loses access to an account, or a second sign-in provider ([0005](0005-passkeys-behind-a-provider-seam.md)) arrives and can serve as recovery.
