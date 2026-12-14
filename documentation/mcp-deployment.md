# Connecting MCP clients: local use and deployment

The Worker serves a remote MCP endpoint at `/mcp` behind OAuth 2.1 with PKCE and dynamic client registration ([0034](decisions/0034-scope-and-revoke-mcp-client-grants.md), [0044](decisions/0044-bind-oauth-consent-to-the-browser-and-serve-mcp-only-from-a-configured-resource.md)). The tools are `list_inbox` (scope `mcp:read`) and `capture_to_inbox` (scope `mcp:capture`).

## Try it locally

1. Copy `applications/web/.dev.vars.example` to `applications/web/.dev.vars`, then run `corepack pnpm run dev`. It prints this worktree's URL (the port comes from `scripts/ports.ts`). The development user (`NARROWLEAF_DEV_USER`) is signed in automatically, so the consent screen needs no passkey.
2. With `MCP_RESOURCE_URL` empty, the resource is the request's own origin plus `/mcp`: `http://localhost:<port>/mcp`, or a checkout's named address such as `https://<branch-slug>.narrowleaf.localhost/mcp`. Nothing else needs configuring. Local KV is a Miniflare namespace in the worktree's state directory.
3. Point a client at `http://localhost:<port>/mcp`. For Claude Code: `claude mcp add --transport http narrowleaf http://localhost:<port>/mcp`, then `/mcp` and choose Authenticate. The browser opens `/authorize`; choose the permissions and Allow.
4. Profile, under Connected apps, lists each approval with Disconnect. The next call with a disconnected approval is refused even though the provider's token has not expired.

## Per-environment configuration

Every environment (default, `production`, `preview`, `end-to-end`) declares the same two things in `applications/web/wrangler.jsonc`. Bindings and variables are not inherited by an environment, so each one repeats them.

| Name               | Kind         | Holds                                                                                                                                 |
| ------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `OAUTH_KV`         | KV namespace | The OAuth provider's registered clients, grants, authorization codes and tokens. One namespace per environment, never shared.         |
| `MCP_RESOURCE_URL` | Plain `var`  | The canonical https URL of `/mcp` for the environment, for example `https://narrowleaf.example.com/mcp`. No trailing slash, no query. |

`MCP_RESOURCE_URL` is set only for production, to `https://narrowleaf.lostgradient.workers.dev/mcp`. It is empty for every other environment, and an empty value turns MCP off everywhere except a loopback origin (`localhost`, `127.0.0.1` or a `*.localhost` name). Nothing is served at `/mcp`, `/authorize`, `/oauth/*` or `/.well-known/oauth-*` on a deployed Worker until the variable is set, and a request whose origin is not the origin of the configured URL is also not served by the provider. Setting it is a deliberate step per environment.

The variable is not a secret and the Worker needs no OAuth secret: the provider keeps its own encryption keys in KV.

## Before the first deploy

1. Choose the namespace. `OAUTH_KV` has no `id` in the file, so `wrangler deploy` provisions one per Worker the first time (Wrangler's automatic resource provisioning). To pin an existing namespace instead, create it (`wrangler kv namespace create OAUTH_KV --env <name>`) and add its `id` to that environment's `kv_namespaces` entry. Preview and production must not share an id.
2. Set `MCP_RESOURCE_URL` for the environment in `wrangler.jsonc` (or in the dashboard, if the variable is managed there) to the URL clients will use.
3. Deploy with the existing scripts (`release` for production, `deploy:preview` for preview). `release` needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the token needs permission to edit Workers KV if Wrangler provisions the namespace.
4. Check `GET <resource origin>/.well-known/oauth-protected-resource/mcp` returns the resource URL, and `GET <resource origin>/.well-known/oauth-authorization-server` lists the three endpoints.

## What is stored where

- **Provider grants and tokens**: `OAUTH_KV`. This is not the authority on access.
- **App grants and pending consents**: each person's own `OwnerStore`/`User` object (`mcp_grants`, `mcp_pending_consents`). Every MCP call checks the app grant in the same Durable Object call as the work, so Disconnect holds as soon as it is written.
- **Local development and tests**: both live in the worktree's local state ([0008](decisions/0008-per-worktree-local-state.md)).

## Not covered here

Native Claude Code and Codex walkthroughs, the preview and production deployments themselves, and the manual screen-reader pass are done by the owner.
