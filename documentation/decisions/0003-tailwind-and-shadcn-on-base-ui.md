# 0003. Styling is Tailwind CSS 4, with shadcn components built on Base UI

- Date: 2026-12-08
- Status: Accepted

## Choice

Tailwind CSS 4 with CSS-first configuration in the app stylesheet; there is no `tailwind.config` file. Components come from the shadcn CLI using a Base UI style (`base-nova` in `components.json`), so generated components import `@base-ui/react`. They're copied into `application/components/ui` and owned by this repository, not installed as a package.

## Why

Owning the component source means changing a component is editing a file, not fighting a library. Base UI provides the accessible behavior underneath.

## Costs

Updates from shadcn are re-generated and merged by hand.

## Where it applies

`application/components/ui`, `components.json`, the app stylesheet.

## Reopen when

A component we need has no Base UI equivalent and building it by hand would cost more than a different primitive library.
