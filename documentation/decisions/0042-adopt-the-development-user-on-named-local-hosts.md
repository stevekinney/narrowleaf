# 0042. Local development adopts a development user on loopback and named local hosts, and authorization still runs

- Date: 2026-12-09
- Status: Accepted

Supersedes [0007](0007-development-user.md). It restates 0007 with one change: which hosts count as local.

## Choice

Locally, when there's no valid session cookie, middleware adopts the user named by `NARROWLEAF_DEV_USER` in `.dev.vars`, for example `dev-alex`. It skips only the session check: it still gets that person's `OwnerStore` by name and puts the stub on context, and everything after runs the production path.

The branch fails closed three ways:

- it sits behind `import.meta.env.DEV`, so production builds don't contain it;
- it also requires the variable to be set and the request host to be local: exactly `localhost` or `127.0.0.1`, or a name that ends in `.narrowleaf.localhost` on a label boundary, which is where [0041](0041-name-local-addresses-from-the-branch.md) puts every checkout;
- a deployed Worker that finds the variable set answers 503 on every route instead of adopting anyone.

For more than one person locally, a `dev` sign-in provider, registered only in development, offers "Sign in as" with a name. It returns a `VerifiedIdentity` like any provider ([0005](0005-passkeys-behind-a-provider-seam.md)), so the real session and cookie path runs.

## Why

Day-to-day work shouldn't need a passkey ceremony or an OAuth round trip. Multi-person isolation must still be exercised locally and in tests, so development changes who you are, never what you're allowed to touch.

A named address is the normal way to open a checkout now. Without this change the development user vanishes there: on 2026-12-09 `/inbox` on a named address answered 302 to sign-in while loopback answered 200. A bare `endsWith("localhost")` would also match `evil-localhost` and `attacker.localhost`, so the suffix is the exact `.narrowleaf.localhost` and nothing broader. The DEV-build check and the 503 guard are unchanged, so a deployed Worker still never adopts anyone.

## Costs

There's a code path that exists only in development, and the 503 guard has to be tested against a production build. The host check now has a suffix rule that tests must hold to the label boundary.

## Where it applies

The session middleware, `applications/web/application/library/middleware/adopt-development-user.ts`, `.dev.vars`, the seed script.

## Reopen when

Any test or route behaves differently for the development user than for a signed-in person, beyond the missing cookie. Also if a host outside `.narrowleaf.localhost` is ever adopted in a development build.
