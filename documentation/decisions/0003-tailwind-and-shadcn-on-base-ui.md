# 0003. Styling is Tailwind CSS 4, with shadcn components built on Base UI

- Date: 2026-12-08
- Status: Accepted

## Choice

Tailwind CSS 4 with CSS-first configuration in the app stylesheet; there is no `tailwind.config` file. Components come from the shadcn CLI using a Base UI style (`base-nova` in `components.json`), so generated components import `@base-ui/react`. They're copied into `packages/components/source/ui` and owned by this repository, not installed as a package.

## Why

Owning the component source means changing a component is editing a file, not fighting a library. Base UI provides the accessible behavior underneath.

## Costs

Updates from shadcn are re-generated and merged by hand.

2026-12-08: shadcn 4.24.1's `add` writes `import { cn } from "cn"`, the npm package, whatever the `utils` alias says, and edits `package.json`. So components are vendored. To add or update one: in a scratch folder outside the repository, create a `package.json`, a `tsconfig.json` with `paths: { "@/*": ["./source/*"] }`, a copy of `packages/components/components.json` with `tailwind.css` set to `app.css`, an `app.css` with `@import "tailwindcss";` and a `source/library/class-names.ts` with `cn`; run `pnpm dlx shadcn@4.24.1 add <name>`; copy the file into `packages/components/source/ui/`; replace `from "cn"` with `from "../library/class-names.ts"`; apply the edits listed in the theme issue (minimum heights, no per-component focus ring).

## Where it applies

`packages/components/source/ui`, `components.json`, the app stylesheet.

## Reopen when

A component we need has no Base UI equivalent and building it by hand would cost more than a different primitive library.
