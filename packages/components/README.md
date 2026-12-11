# `@narrowleaf/components`

Shared building blocks: shadcn components on Base UI, plus Narrowleaf's own small composed ones. Nothing here knows about tasks, routes or sign-in. The package imports only `@narrowleaf/domain` among workspace packages, and exposes explicit subpaths, never an index file ([0003](../../documentation/decisions/0003-tailwind-and-shadcn-on-base-ui.md), [0023](../../documentation/decisions/0023-pnpm-workspace.md)).

```mermaid
flowchart BT
  baseUi["@base-ui/react<br/>behavior and accessibility"] --> ui
  classNames["class-names<br/>cn()"] --> ui
  classNames --> own
  subgraph package["packages/components/source"]
    ui["ui/<br/>vendored shadcn"]
    own["Composed here"]
  end
  ui --> web["applications/web"]
  own --> web
```

## What is available

Import by subpath: `import { Button } from "@narrowleaf/components/button"`.

| Import                                 | Exports                                                                                                                                             | Source                                                    | Notes                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `@narrowleaf/components/button`        | `Button`, `buttonVariants`                                                                                                                          | [`ui/button.tsx`](source/ui/button.tsx)                   | Variants `default`, `outline`, `secondary`, `ghost`, `destructive`, `link`. Sizes `default`, `sm`, `lg`, `icon`. |
| `@narrowleaf/components/input`         | `Input`                                                                                                                                             | [`ui/input.tsx`](source/ui/input.tsx)                     | 44 px tall.                                                                                                      |
| `@narrowleaf/components/label`         | `Label`                                                                                                                                             | [`ui/label.tsx`](source/ui/label.tsx)                     |                                                                                                                  |
| `@narrowleaf/components/dropdown-menu` | `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuGroup`, `DropdownMenuLabel`, `DropdownMenuItem`, `DropdownMenuSeparator` | [`ui/dropdown-menu.tsx`](source/ui/dropdown-menu.tsx)     | Where destructive actions go, such as Sign out.                                                                  |
| `@narrowleaf/components/alert-dialog`  | `AlertDialog`, `AlertDialogActions`, `AlertDialogClose`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogTitle`                         | [`ui/alert-dialog.tsx`](source/ui/alert-dialog.tsx)       | A confirmation that names what it affects. Opening focuses Cancel.                                               |
| `@narrowleaf/components/notice`        | `Notice`                                                                                                                                            | [`notice.tsx`](source/notice.tsx)                         | `tone`: `warning`, `destructive`, `success`, `info`. `role`: `alert` interrupts, `status` waits.                 |
| `@narrowleaf/components/brand-mark`    | `BrandMark`                                                                                                                                         | [`brand-mark.tsx`](source/brand-mark.tsx)                 | The mark and wordmark. `markSize`, `wordmarkClassName`.                                                          |
| `@narrowleaf/components/class-names`   | `cn`                                                                                                                                                | [`library/class-names.ts`](source/library/class-names.ts) | Merges Tailwind classes.                                                                                         |

Tests sit beside them: [`target-sizes.test.ts`](source/target-sizes.test.ts) holds the 44 px rule.

## Adding or updating a shadcn component

`shadcn add` doesn't work in place here: it imports `cn` from the npm package and edits `package.json`. The steps that do work are in [0003](../../documentation/decisions/0003-tailwind-and-shadcn-on-base-ui.md). After copying the file in:

1. Add its subpath to `exports` in [`package.json`](package.json), and a row to the table above.
2. Keep the local edits: minimum heights for the 44 px target, and no per-component focus ring.
3. Add a case to `target-sizes.test.ts` if it can be tapped.

Components that need a route, a hook from the application or a Narrowleaf word belong in [the application's components](../../applications/web/application/components/README.md) instead.
