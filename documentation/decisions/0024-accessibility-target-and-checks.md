# 0024. Every screen meets WCAG 2.2 AA, works from the keyboard, and is checked automatically in the end-to-end tests

- Date: 2026-12-08
- Status: Accepted

## Choice

**The target is WCAG 2.2 level AA**, in light and dark, at 320 px wide and at 200% zoom. A screen that misses it isn't done.

**Structure.**

- Every page has one `h1`, a `main`, and a `<title>` of the form "View · List · Narrowleaf", such as "Done · Inbox · Narrowleaf". Error pages each get their own title.
- Every `nav` has an `aria-label`, and the current item carries `aria-current="page"`.
- Signed-in pages start with a "Skip to your tasks" link that targets `main` (`tabindex="-1"`).
- Controls are native elements: `<button>`, `<a href>`, `<input>` with a `<label for>`. Nothing gets `role` or `onClick` on a `div` or `span`. A control that can't be used right now is a disabled `<button>`, never a link styled to look disabled.

**Tasks.**

- A task's checkbox is labelled by its title alone. Metadata such as "Captured 9:42 AM" is linked with `aria-describedby`, so a screen reader says the title first.
- Titles render with `dir="auto"` ([0015](0015-task-list-contract.md)).

**Feedback.**

- Successful writes are announced through one `role="status"` region per page. A session that ends mid-use is announced with `role="alert"`.
- Field errors use `aria-invalid` and `aria-describedby`, and the form keeps what was typed ([0016](0016-error-contract-and-request-ids.md)). A submit button stays enabled when input is invalid, so the reason is announced on submit and not hidden behind a dead button.
- Changes from elsewhere ([0018](0018-change-versions-before-sync.md)) are announced politely. They never move focus or move rows under the reader.

**Focus.**

- Every focusable element shows a 2 px `ring` outline on `:focus-visible`.
- After a task is completed with JavaScript running, focus moves to the next task's checkbox, or the previous one if it was the last, or the capture field if the list is now empty.
- Menus and dialogs close on Escape and return focus to whatever opened them. The shadcn components on Base UI ([0003](0003-tailwind-and-shadcn-on-base-ui.md)) do this; anything hand-built must too.
- An error page moves focus to its `h1`.

**Sizes and colour.**

- Interactive targets are at least 44 px on phones, and never below WCAG's 24 px target-size rule elsewhere.
- Heights that hold text use `min-height`, so increased text spacing doesn't clip them.
- Colour comes only from the theme's semantic roles, whose required contrast pairs pass in both modes. A state is never shown by colour alone: there's always text, an icon with a label, or `aria-current`.
- In forced-colours mode, the selected nav item and the selected view get an outline.
- Motion is turned off under `prefers-reduced-motion`.

**Keyboard shortcuts**, when they arrive, follow WCAG 2.1.4:

- single-character shortcuts can be turned off or remapped;
- they never fire while a text field has focus;
- "?" lists them.

**Checks.**

- Every Playwright journey runs an axe scan (`@axe-core/playwright`, pinned per [0021](0021-pnpm-with-pinned-dependencies.md)) on each page it visits. Any serious or critical violation fails the test.
- Each journey also runs once using only the keyboard.
- Automated scans miss a lot. So before a screen first ships, someone checks it by hand with VoiceOver, and with Windows High Contrast or forced-colours emulation.

## Why

- **One place to look.** The mockups now design these rules in (skip link, label structure, a real disabled button, forced colours). Without a record, the build would rediscover each one, or quietly drop it.
- **Shared code needs shared rules.** Capture and completion work without JavaScript ([0002](0002-react-router-on-one-cloudflare-worker.md)), and the same pages must work with a screen reader and a keyboard. Both hold only if every route follows the same rules.
- **Why axe runs inside the journeys.** A scan inside each journey costs almost nothing and catches regressions the moment they land.
- **Rejected:** a separate accessibility test suite, because it drifts from the real journeys. Level AAA, because some of its rules, such as 7:1 contrast everywhere, conflict with the agreed theme for no clear gain in a task app.

## Costs

- Each journey takes slightly longer.
- Focus management after completion is a few lines of client code that must be kept working.
- The manual screen-reader pass is a person's time before each new screen ships.

## Where it applies

Every route module in `applications/web`, `packages/components` (shadcn and our own components, [0023](0023-pnpm-workspace.md)), the application stylesheet, and the Playwright suite ([0009](0009-test-stack.md), [0022](0022-tests-with-every-change.md)).

## Reopen when

An axe rule we can't satisfy keeps failing in a way the manual check shows to be a false positive. Or a feature such as drag-and-drop reordering, or a dense keyboard-first list, needs an interaction model these rules don't cover.
