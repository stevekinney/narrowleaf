# 0019. Each person has a stored time zone, and the server renders dates in it

- Date: 2026-12-08
- Status: Accepted

## Choice

- **Captured at sign-up.** The browser's time zone is captured at sign-up from `Intl.DateTimeFormat().resolvedOptions().timeZone`, sent with the form, and stored as an IANA name in `profile.time_zone`.
- **Validated.** The server checks the name by constructing an `Intl.DateTimeFormat` with it, and falls back to `UTC` if it's invalid.
- **Changeable later.** The steel thread stores the zone at sign-up only. A Profile control to show and change it comes in a later change, with its own mockup.
- **Rendered in that zone.** Every date the server renders ("Captured 9:42 AM", Done grouped by day, later tickler and due dates) uses the person's stored zone, never the Worker's (UTC) and never the client's at render time.
- **Relative times** such as "2 minutes ago" are computed against the request's time on the server, and hydration renders the same string. A client-side clock only updates them after hydration.
- **Storage stays in UTC.** Timestamps are stored as UTC milliseconds ([0015](0015-task-list-contract.md)). Only rendering and day boundaries use the zone.

## Why

The server renders pages but doesn't know the reader's time zone. Rendering in UTC puts late-evening tasks under the wrong day in Done. Rendering in the browser's zone after load makes the server's HTML and the hydrated page disagree. A stored zone makes the server's output correct and stable.

## Costs

Someone who travels sees dates in their home zone until they change it in Profile. A later "use this device's time zone" prompt can offer the switch.

## Where it applies

Sign-up, the `profile` table, Profile, every component that renders a date, and Done's day grouping.

## Reopen when

People regularly see dates in the wrong zone, or a feature such as reminders needs the zone of the device rather than the person.
