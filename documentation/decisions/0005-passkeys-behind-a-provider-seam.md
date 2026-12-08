# 0005. People sign in with passkeys, behind a seam that takes other providers

- Date: 2026-12-08
- Status: Accepted

## Choice

Passkeys (WebAuthn, using `@simplewebauthn/server` and `@simplewebauthn/browser`) until they hurt. Every sign-in provider is one module in `application/lib/auth/providers/` with two calls:

```ts
type VerifiedIdentity = {
  provider: "passkey" | "github" | "dev";
  subject: string;
  displayName?: string;
};

interface SignInProvider {
  id: VerifiedIdentity["provider"];
  start(request: Request, env: Env): Promise<Response>;
  finish(request: Request, env: Env): Promise<VerifiedIdentity>;
}
```

Shared code takes a `VerifiedIdentity`, maps it to a user through the directory, creates the session and sets the cookie. Routes are `/auth/:provider/start` and `/auth/:provider/finish`.

- User ids are random and ours, never a provider's id. The directory maps `(provider, subject)` to them, so one person can hold several identities.
- Provider state (a passkey challenge now, an OAuth state and PKCE verifier later) lives in the directory's `auth_attempts` table: single use, ten minutes, tied to the browser by a cookie.
- A second identity is linked only while signed in, never by matching email.
- Sign-in accepts a same-origin `return` path.

Amended 2026-12-08: the [steel-thread contract](../steel-thread-contract.md#the-provider-seam) gives the exact types. `finish` may return a failure `Response`, which the route sends unchanged. Providers take the router context instead of `env` ([0011](0011-kebab-case-names-and-full-words.md)). The identity also carries `timeZone`, and optionally `newUser` and `passkey`, so the shared code can write the new person and their first passkey before linking.

## Why

Passkeys need no outside account and no registered OAuth app per environment, and they work offline. The seam means adding GitHub later is one module, one OAuth app per environment, two secrets and a button, with no change to sessions, middleware or data.

## Costs

The passkey relying party ID is the host name, so a passkey made on preview won't sign in to production, and each environment needs its own passkeys.

## Where it applies

`application/lib/auth/`, the `/auth/*` routes, the directory object.

## Reopen when

Passkey enrollment or recovery becomes the main source of support pain, or a provider can't be expressed as `start` and `finish` ending in a `VerifiedIdentity`.
