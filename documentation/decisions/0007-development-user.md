# 0007. Local development adopts a development user, and authorization still runs

- Date: 2026-12-08
- Status: Superseded by 0042

## Choice

Locally, when there's no valid session cookie, middleware adopts the user named by `NARROWLEAF_DEV_USER` in `.dev.vars`, for example `dev-alex`. It skips only the session check: it still gets that person's `OwnerStore` by name and puts the stub on context, and everything after runs the production path.

The branch fails closed three ways:

- it sits behind `import.meta.env.DEV`, so production builds don't contain it;
- it also requires the variable to be set and the request host to be `localhost` or `127.0.0.1`;
- a deployed Worker that finds the variable set answers 503 on every route instead of adopting anyone.

For more than one person locally, a `dev` sign-in provider, registered only in development, offers "Sign in as" with a name. It returns a `VerifiedIdentity` like any provider ([0005](0005-passkeys-behind-a-provider-seam.md)), so the real session and cookie path runs.

## Why

Day-to-day work shouldn't need a passkey ceremony or an OAuth round trip. Multi-person isolation must still be exercised locally and in tests, so development changes who you are, never what you're allowed to touch.

## Costs

There's a code path that exists only in development, and the 503 guard has to be tested against a production build.

## Where it applies

The session middleware, `application/lib/auth/providers/dev.server.ts`, `.dev.vars`, the seed script.

## Reopen when

Any test or route behaves differently for the development user than for a signed-in person, beyond the missing cookie.
