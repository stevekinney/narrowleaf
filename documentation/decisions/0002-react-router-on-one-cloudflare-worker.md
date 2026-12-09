# 0002. React 19 and React Router 8 framework mode run on one Cloudflare Worker

- Date: 2026-12-08
- Status: Accepted

## Choice

The app is React 19 with React Router 8 in framework mode, rendered on the server and deployed as a single Cloudflare Worker with static assets. Loaders read, actions write, and forms work before JavaScript loads. Request-scoped values (the owner id, the owner's Durable Object stub) travel on React Router's `RouterContextProvider` as typed keys made with `createContext`. Local development runs inside workerd through `@cloudflare/vite-plugin`, and `wrangler deploy` ships it.

## Why

One deploy unit keeps the first slice small: the web app, sign-in and later the MCP endpoint share one Worker and one set of bindings. Running locally in workerd means local behavior matches production, including Durable Objects.

## Costs

Everything is bound to the Workers runtime: Node-only libraries need `nodejs_compat` or don't work at all.

## Where it applies

`workers/app.ts`, `application/root.tsx`, every route module, `vite.config.ts`, `wrangler.jsonc`.

## Reopen when

A piece of the system needs a runtime or a scaling shape one Worker can't give it.
