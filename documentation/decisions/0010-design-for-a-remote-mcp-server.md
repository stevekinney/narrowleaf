# 0010. The design leaves room for a remote MCP server that people OAuth into

- Date: 2026-12-08
- Status: Accepted (built later; the constraints apply now)

## Choice

Later, the same Worker gets wrapped in `OAuthProvider` from `@cloudflare/workers-oauth-provider`. Requests under `/mcp` go to an MCP handler built with the `agents` package; everything else still goes to React Router, which owns `/authorize`. A person adds the server to Claude, signs in with their passkey at `/authorize`, consents to `mcp:read` and `mcp:write`, and `completeAuthorization` stores their user id in the grant. Each MCP call's verified token yields that user id, and the handler gets their `OwnerStore` exactly as middleware does. The handler checks scopes itself; the library advertises them but doesn't enforce them. Grants live in a KV namespace bound as `OAUTH_KV`.

Constraints that apply now, so this stays cheap:

- **Domain operations live on `OwnerStore`** (`captureToInbox`, `completeTask`, `listInbox`). Route actions are thin, so MCP tools can be thin too.
- **Sign-in accepts a same-origin `return` path**, so `/authorize` can send someone through a passkey and back to consent.
- **The Worker entry is one plain `fetch` export**, so it can be wrapped without restructuring.
- **User ids are ours**, random and provider-independent ([0005](0005-passkeys-behind-a-provider-seam.md)).

## Why

The goal is for anyone to add Narrowleaf to Claude and run their whole task system from there. Two doors (the browser cookie and the MCP token) that both end in a verified user id keep one authorization rule for both.

## Costs

Logic that lands in a route action instead of on the object will have to move before MCP ships.

## Where it applies

`workers/owner-store.ts` (where domain operations go), the sign-in routes, `workers/app.ts`.

## Reopen when

A tool needs to act across people, or the OAuth library can't express the consent and scopes we need.
