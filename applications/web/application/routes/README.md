# Routes

Every URL Narrowleaf answers. The table of contents is [`routes.ts`](../routes.ts); this page is the picture of it. When the two disagree, `routes.ts` wins: fix this page.

Decisions behind it: [0002](../../../../documentation/decisions/0002-react-router-on-one-cloudflare-worker.md) (loaders read, actions write, forms work without JavaScript), [0004](../../../../documentation/decisions/0004-durable-object-per-person.md) (authorization is structural), [0005](../../../../documentation/decisions/0005-passkeys-behind-a-provider-seam.md) (one start and one finish for every sign-in provider) and [0007](../../../../documentation/decisions/0007-development-user.md) (the development user).

## The route tree

Nesting is layout nesting: a child renders inside its parent's `<Outlet />`. Solid boxes are pages. Rounded boxes are resource routes with no UI. Dashed boxes exist only in a development build.

```mermaid
flowchart LR
  root["root.tsx<br/>middleware, error boundary"]

  root --> home("/ · home<br/>redirect only")
  root --> signedIn

  subgraph signedIn["signed-in.tsx · layout, requires a session"]
    direction TB
    inbox["/inbox"]
    done["/inbox/done"]
    clarify["/inbox/:taskId/clarify"]
    focus["/focus"]
    profile["/profile"]
  end

  root --> signIn["/sign-in"]
  root --> createAccount["/create-account"]
  root --> inboxUpdates("/inbox/updates · WebSocket")
  root --> signOut("/sign-out · POST")
  root --> authStart("/auth/:provider/start · POST")
  root --> authFinish("/auth/:provider/finish · POST")
  root --> passkeyStart("/profile/passkeys/start · POST")
  root --> passkeyFinish("/profile/passkeys/finish · POST")
  root -.-> devSignIn["/sign-in/development"]
  root -.-> devSeed("/development/seed · POST")
  root -.-> devRemoteCapture("/development/remote-capture · POST")
  root --> notFound["* · not-found"]

  classDef resource fill:#f4f4f5,stroke:#71717a;
  classDef development stroke-dasharray: 4 3;
  class home,inboxUpdates,signOut,authStart,authFinish,passkeyStart,passkeyFinish,devSeed,devRemoteCapture resource;
  class devSignIn,devSeed,devRemoteCapture development;
```

The profile passkey routes and `/sign-out` sit outside the layout on purpose. The layout's loader redirects a signed-out request to `/sign-in`, and these routes need to answer `401` instead.

## Every route

"Reads" is the loader, "Writes" is the action. Durable Object calls are the `User` stub (one per person) or the `Directory`. Most `POST`-only routes answer a `GET` with `405` and an `Allow` header; the two profile passkey routes have no loader at all.

| Path                                       | File                                                             | Session           | Reads                                                                | Writes                                                                                                                                           | Renders                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `/`                                        | [`home.tsx`](home.tsx)                                           | Either            | Redirects to `/inbox`, or to `/sign-in`                              | None                                                                                                                                             | Nothing                                                                                                                |
| `/sign-in`                                 | [`sign-in.tsx`](sign-in.tsx)                                     | Signed out        | Redirects a signed-in person to their return path                    | None; the passkey ceremony calls `/auth/passkey/*`                                                                                               | `AuthenticationPage`, `PasskeySignIn`                                                                                  |
| `/create-account`                          | [`create-account.tsx`](create-account.tsx)                       | Signed out        | Redirects a signed-in person to their return path                    | None; the ceremony calls `/auth/passkey/*` with the invite code                                                                                  | `AuthenticationPage`, `CreateAccountForm`                                                                              |
| `/sign-in/development`                     | [`development-sign-in.tsx`](development-sign-in.tsx)             | Signed out        | `404` outside a development build                                    | Plain form `POST` to `/auth/development/finish`                                                                                                  | `AuthenticationPage`, `DevelopmentSignInForm`                                                                          |
| `/auth/:provider/start`                    | [`authentication-start.tsx`](authentication-start.tsx)           | Either            | `405`; `404` for an unknown provider                                 | `provider.start`                                                                                                                                 | JSON                                                                                                                   |
| `/auth/:provider/finish`                   | [`authentication-finish.tsx`](authentication-finish.tsx)         | Either            | `405`; `404` for an unknown provider                                 | `provider.finish`, then a session cookie and `303`, or JSON `redirectTo`                                                                         | JSON or redirect                                                                                                       |
| `/sign-out`                                | [`sign-out.tsx`](sign-out.tsx)                                   | Either            | `405`                                                                | `user.revokeSession`, then `303` to `/sign-in?notice=signed-out`                                                                                 | Nothing                                                                                                                |
| `/inbox`                                   | [`inbox.tsx`](inbox.tsx)                                         | Required          | `user.listInbox`, paged by `?cursor=`                                | `intent=capture`: `user.captureToInbox`. `intent=complete`: `user.completeTask`                                                                  | `CaptureForm`, `InboxTaskList`, `InboxEmptyState`, `InboxPagesNavigation`, `ConnectionBanners`, `ListFilterNavigation` |
| `/inbox/done`                              | [`done.tsx`](done.tsx)                                           | Required          | `user.listDone`, paged by `?cursor=`                                 | None                                                                                                                                             | `CompletedTaskList`, `DoneEmptyState`, `DonePagesNavigation`, `ListFilterNavigation`                                   |
| `/inbox/:taskId/clarify`                   | [`clarify.tsx`](clarify.tsx)                                     | Required          | `user.findOpenCapture`                                               | `user.clarifyCapture`, then redirects to the Inbox                                                                                               | `ClarifyForm`                                                                                                          |
| `/inbox/updates`                           | [`inbox-updates.ts`](inbox-updates.ts)                           | Required, socket  | `426` without an upgrade; `401` without a session                    | None; `user.fetch` registers a hibernatable WebSocket that only sends `{ version }`                                                              | A WebSocket                                                                                                            |
| `/focus`                                   | [`focus.tsx`](focus.tsx)                                         | Required          | `user.listFocus`, paged by `?cursor=`                                | `intent=complete`: completes the action                                                                                                          | `FocusActionList`, `FocusEmptyState`, `FocusPagesNavigation`, `ConnectionBanners`, `ListFilterNavigation`              |
| `/profile`                                 | [`profile.tsx`](profile.tsx)                                     | Required          | `user.getProfile`, `user.listPasskeys`                               | `intent=rename`: `user.renameProfile`. `intent=remove-passkey`: `user.removePasskey`                                                             | `ProfileNameForm`, `PasskeysSection`                                                                                   |
| `/profile/passkeys/start`                  | [`profile-passkey-start.tsx`](profile-passkey-start.tsx)         | Required, as JSON | None                                                                 | Registration options and an attempt cookie; `401`, `429` as JSON                                                                                 | JSON                                                                                                                   |
| `/profile/passkeys/finish`                 | [`profile-passkey-finish.tsx`](profile-passkey-finish.tsx)       | Required, as JSON | None                                                                 | Verifies and stores the second passkey; `401`, `409`, `429` as JSON                                                                              | JSON                                                                                                                   |
| `/profile/connected-applications/:grantId` | [`profile-disconnect.tsx`](profile-disconnect.tsx)               | Required          | `user.getMcpGrant`                                                   | None here: the confirmation page posts `intent=disconnect` to `/profile`                                                                         | The Disconnect confirmation for one approval, for when JavaScript is off                                               |
| `/authorize`                               | [`oauth-authorize.tsx`](oauth-authorize.tsx)                     | Required          | `user.createPendingConsent` after the provider validates the request | Allow: `user.approvePendingConsent`, then the provider issues the code. Deny: `user.consumePendingConsent`. `422` when no permission is selected | `ConsentForm`, `ConsentError`                                                                                          |
| `/development/seed`                        | [`development-seed.tsx`](development-seed.tsx)                   | Required          | `404` outside a development build; `405`                             | `user.seedSampleTasks`                                                                                                                           | JSON                                                                                                                   |
| `/development/remote-capture`              | [`development-remote-capture.ts`](development-remote-capture.ts) | Required          | `404` outside a development build; `405`                             | `user.captureAndPublish`, as a remote capture would                                                                                              | JSON                                                                                                                   |
| `*`                                        | [`not-found.tsx`](not-found.tsx)                                 | Either            | `404`                                                                | `404`                                                                                                                                            | The root error boundary                                                                                                |

[`signed-in.tsx`](signed-in.tsx) is the layout around `/inbox`, `/inbox/done`, `/inbox/:taskId/clarify`, `/focus` and `/profile`. Its loader reads `user.getProfile` and `user.inboxSummary` once, and its component renders the skip link, `SignedInHeader` and `<main>`. These pages read its data with `useRouteLoaderData("routes/signed-in")`.

## What runs before every route

[`root.tsx`](../root.tsx) lists the middleware, and the order matters. Each step can end the request.

```mermaid
flowchart TD
  request([Request]) --> requestId["requestIdMiddleware<br/>Reads cf-ray or makes an id"]
  requestId --> development{"developmentGuard<br/>development user set<br/>in a production build?"}
  development -- yes --> unavailable[/"503"/]
  development -- no --> origin{"originCheck<br/>write with a foreign Origin?"}
  origin -- yes --> forbidden[/"403"/]
  origin -- no --> session["sessionMiddleware<br/>Directory.hasUser, then user.verifySession.<br/>In a development build, adopts the development user."]
  session --> route["The matched route"]
  route --> guard{"requireOwner?"}
  guard -- "no session" --> signInRedirect[/"Redirect to /sign-in?return=…"/]
  guard -- "session" --> handled(["Loader or action runs"])
```

`sessionMiddleware` is the only place that looks up a person, and `requireOwner` is the only way a route gets their `User` stub. A route never picks an object from a URL, form field or header, so someone else's id has nowhere to go ([0004](../../../../documentation/decisions/0004-durable-object-per-person.md)).

## Signing in

Passkey sign-in and sign-up share two endpoints. The browser holds the ceremony, and the server holds the challenge in an attempt cookie plus a `Directory` row.

```mermaid
sequenceDiagram
  actor Person
  participant Page as /sign-in or /create-account
  participant Start as POST /auth/passkey/start
  participant Finish as POST /auth/passkey/finish
  participant Directory
  participant User as User object

  Person->>Page: Open the page
  Page->>Start: fetch, with the invite code on sign-up
  Start->>Directory: createAttempt
  Start-->>Page: WebAuthn options and attempt cookie
  Page->>Person: Browser asks for the passkey
  Person-->>Page: Signed challenge
  Page->>Finish: fetch with Accept: application/json
  Finish->>Directory: takeAttempt, findUser or linkIdentity
  Finish->>User: createSession (and initializeOwner on sign-up)
  Finish-->>Page: Set-Cookie and { redirectTo }
  Page->>Person: Navigates to /inbox
```

The development provider skips the ceremony. Its form posts straight to `/auth/development/finish` and gets a `303` back, so it works without JavaScript.

## Adding a route

1. Add it to [`routes.ts`](../routes.ts). Put it inside the `signed-in.tsx` layout only if it is a page that needs a session. A JSON route goes outside.
2. Name the file after what it does, in kebab-case ([0011](../../../../documentation/decisions/0011-kebab-case-names-and-full-words.md)), and use `requireOwner` or `ownerOrNull` for the person. Never read an id from the request.
3. Add a row to the table and a box to the tree on this page.
4. Add a test beside it, named after the route. A route that changes a user journey updates its Playwright spec ([0022](../../../../documentation/decisions/0022-tests-with-every-change.md)).
