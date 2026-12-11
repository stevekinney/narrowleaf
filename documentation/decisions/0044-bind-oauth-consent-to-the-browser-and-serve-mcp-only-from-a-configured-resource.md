# 0044. Bind each OAuth consent to the browser that opened it, and serve MCP only from a configured resource

- Date: 2026-12-09
- Status: Accepted

This works inside [0034](0034-scope-and-revoke-mcp-client-grants.md) and changes none of it.

## Choice

**Pending consents.** Opening `/authorize` for a request the provider accepts, with a person signed in, stores a pending consent in that person's own `OwnerStore`: an opaque id, the authorization request's path and query, and the SHA-256 of a random secret. The secret travels only in an `HttpOnly`, `SameSite=Lax`, `Path=/` cookie (`__Host-mcp-consent` on https, `mcp-consent` on a loopback http origin), and the consent form carries the id. Allow and Deny need all three to agree: the signed-in person's store holds the id, the cookie hashes to the stored value, and the stored request still parses. A pending consent lives ten minutes, an owner holds at most twenty, and a consent that is answered, denied or expired cannot be answered again. Allow with nothing selected, or with a scope the client didn't ask for, is refused and leaves the pending consent live. When the person has a verified session (passkey sign-in or the development sign-in form), the stored value is the SHA-256 of the cookie secret followed by that session's id, so a consent made in one session can't be allowed, denied or even found from another session of the same person. The person who has no session, the development user adopted on a local host, is bound by the cookie secret alone. Neither the secret nor the session id is stored, and the session id comes only from the session middleware's verification, never from the request.

**Change version.** Creating and consuming a pending consent each bump the owner's change version once, like every other write ([0018](0018-change-versions-before-sync.md), [0036](0036-refresh-the-open-inbox-after-remote-capture.md)). A refused call, a no-op disconnect and a repeated disconnect do not.

**Where MCP is served.** The OAuth provider fixes its resource at construction, and the resource must be a canonical https URL (http only on loopback). The Worker builds one provider per resource, and serves OAuth and `/mcp` only when the request's origin is the origin of `MCP_RESOURCE_URL`, or, when that variable is empty, on a loopback origin (`http://localhost`, `http://127.0.0.1` or a `*.localhost` name over http or https, such as a checkout's named address) so local development and Playwright work. Everywhere else the variable stays empty and MCP is off, which is the safe default: turning it on in a deployed environment is a deliberate setting of that environment (`documentation/mcp-deployment.md`).

## Why

A pending consent that only the signed-in browser can answer stops someone who learns a consent id, or a stale one, from approving a client on another person's behalf, and a stored request means the form can't be used to widen what the client asked for. Keeping it in the person's own object keeps the boundary of [0004](0004-durable-object-per-person.md) and needs no new shared table. A fixed resource per environment follows the provider's audience check: a token minted for one resource is refused at any other.

## Costs

Every consent screen is one Durable Object write, and a person who opens many consent screens without answering them is held to twenty live ones. Each deployed environment needs its own `MCP_RESOURCE_URL` and its own KV namespace before MCP works there.

## Where it applies

`applications/web/application/library/mcp/`, the `/authorize` route, `packages/storage` (`mcp_pending_consents`), `wrangler.jsonc`.

## Reopen when

A second client type that can't keep a cookie needs to approve a consent, or the provider supports a resource per request.
