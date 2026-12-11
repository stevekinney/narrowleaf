# Application components

The React components that belong to this application: they know about Narrowleaf's tasks, sign-in and routes. Generic building blocks (`Button`, `Input`, `Notice`) live in [`packages/components`](../../../../packages/components/README.md) instead. Reach for that package first, and add a component here only when it needs a route, a hook from [`library/`](../library/) or a Narrowleaf word.

## How they fit together

Routes compose feature components, feature components compose smaller ones, and everything at the bottom comes from the shared package.

```mermaid
flowchart LR
  subgraph routes["Routes"]
    direction TB
    signedIn["signed-in"]
    inbox["inbox"]
    done["done"]
    clarify["clarify"]
    focus["focus"]
    profile["profile"]
    signIn["sign-in"]
    createAccount["create-account"]
    developmentSignIn["development-sign-in"]
    root["root"]
  end

  subgraph application["This folder"]
    direction TB
    SignedInHeader --> AccountMenu
    CaptureForm
    ConnectionBanners
    InboxTaskList --> CompletableTaskRow
    InboxTaskList --> PendingCapture --> PendingTaskRow
    InboxEmptyState
    InboxPagesNavigation
    ListFilterNavigation
    CompletedTaskList
    DoneEmptyState
    DonePagesNavigation
    ClarifyForm
    FocusActionList --> CompletableTaskRow
    FocusEmptyState
    FocusPagesNavigation
    ProfileNameForm
    PasskeysSection --> AddPasskey
    AuthenticationPage
    PasskeySignIn
    CreateAccountForm
    DevelopmentSignInForm
    RootErrorBoundary --> ErrorPage
  end

  subgraph shared["@narrowleaf/components"]
    direction TB
    Button
    Input
    Label
    Notice
    BrandMark
    DropdownMenu
  end

  signedIn --> SignedInHeader
  inbox --> CaptureForm & ConnectionBanners & InboxTaskList & InboxEmptyState & InboxPagesNavigation & ListFilterNavigation
  done --> CompletedTaskList & DoneEmptyState & DonePagesNavigation & ListFilterNavigation
  clarify --> ClarifyForm & ConnectionBanners
  focus --> FocusActionList & FocusEmptyState & FocusPagesNavigation & ConnectionBanners & ListFilterNavigation
  profile --> ProfileNameForm & PasskeysSection
  signIn --> AuthenticationPage & PasskeySignIn
  createAccount --> AuthenticationPage & CreateAccountForm
  developmentSignIn --> AuthenticationPage & DevelopmentSignInForm
  root --> RootErrorBoundary

  CaptureForm & AddPasskey & CreateAccountForm & DevelopmentSignInForm & ProfileNameForm & PasskeySignIn --> Button
  CreateAccountForm & DevelopmentSignInForm & ProfileNameForm --> Input & Label
  CreateAccountForm & PasskeySignIn --> Notice
  AuthenticationPage & ErrorPage & SignedInHeader --> BrandMark
  AccountMenu --> DropdownMenu
```

## Every component

Each file exports one component of the same name in PascalCase. "Used by" is the nearest parent, so follow the diagram upward for the route.

### The signed-in shell

| Component                                            | What it is                                                                                                            | Used by                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| [`SignedInHeader`](signed-in-header.tsx)             | The brand, the list filters and the account menu. The lists wrap under the other two on a phone.                      | `signed-in` layout       |
| [`AccountMenu`](account-menu.tsx)                    | Profile and Sign out. Sign out is a native form post that also clears this device's drafts. Needs JavaScript to open. | `SignedInHeader`         |
| [`ListFilterNavigation`](list-filter-navigation.tsx) | To do and Done as two links to two pages, not a toggle.                                                               | `inbox`, `done`, `focus` |

### Inbox

| Component                                            | What it is                                                                                                | Used by          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------- |
| [`CaptureForm`](capture-form.tsx)                    | The capture field. A plain `POST` without JavaScript; `data-hydrated` appears once scripts have run.      | `inbox`          |
| [`ConnectionBanners`](connection-banners.tsx)        | Says the browser is offline or the session ended, above the capture field. Never moves focus.             | `inbox`          |
| [`InboxTaskList`](inbox-task-list.tsx)               | One bordered list inside the form that completes tasks without JavaScript.                                | `inbox`          |
| [`CompletableTaskRow`](completable-task-row.tsx)     | One row. The label covers the row, so the row is the touch target. Ticking saves through its own fetcher. | `InboxTaskList`  |
| [`PendingCapture`](pending-capture.tsx)              | The row for the capture in flight, or nothing.                                                            | `InboxTaskList`  |
| [`PendingTaskRow`](pending-task-row.tsx)             | A row while its capture is saving: `Saving…` and a disabled box instead of dimming.                       | `PendingCapture` |
| [`InboxEmptyState`](inbox-empty-state.tsx)           | What the Inbox says when it has no tasks.                                                                 | `inbox`          |
| [`InboxRefreshError`](inbox-refresh-error.tsx)       | Says the open Inbox couldn't be updated, with the manual "Try again".                                     | `inbox`          |
| [`InboxPagesNavigation`](inbox-pages-navigation.tsx) | Plain links to `?cursor=` pages, so paging works without JavaScript.                                      | `inbox`          |

### Done

| Component                                          | What it is                                     | Used by |
| -------------------------------------------------- | ---------------------------------------------- | ------- |
| [`CompletedTaskList`](completed-task-list.tsx)     | One bordered list per day, not a card per row. | `done`  |
| [`DoneEmptyState`](done-empty-state.tsx)           | What Done says when nothing is finished.       | `done`  |
| [`DonePagesNavigation`](done-pages-navigation.tsx) | Plain links to `?cursor=` pages.               | `done`  |

### Focus and Clarify

| Component                                            | What it is                                                                                                      | Used by   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------- |
| [`ClarifyForm`](clarify-form.tsx)                    | The next-action field, Save and Cancel. A failed save puts the wording back and offers Try again.               | `clarify` |
| [`FocusActionList`](focus-action-list.tsx)           | One bordered list inside the form that completes actions without JavaScript: the Inbox's list for next actions. | `focus`   |
| [`FocusEmptyState`](focus-empty-state.tsx)           | What Focus says when there are no next actions, with a way back to the Inbox.                                   | `focus`   |
| [`FocusPagesNavigation`](focus-pages-navigation.tsx) | Plain links to `?cursor=` pages.                                                                                | `focus`   |

### Profile

| Component                                                            | What it is                                                                                          | Used by                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------ |
| [`ProfileNameForm`](profile-name-form.tsx)                           | Rename. The server's refusal wins; otherwise a failed save has its own sentence.                    | `profile`                      |
| [`PasskeysSection`](passkeys-section.tsx)                            | The person's passkeys, with removal. Focus moves once a removal finishes and its row is gone.       | `profile`                      |
| [`AddPasskey`](add-passkey.tsx)                                      | The second-passkey button and its ceremony. It never throws, and it stays focusable while it works. | `PasskeysSection`              |
| [`ConnectedApplicationsSection`](connected-applications-section.tsx) | The Connected apps list, with the disconnect flow and where focus goes afterwards.                  | `profile`                      |
| [`ConnectedApplicationRow`](connected-application-row.tsx)           | One approval: the client's name, what it may do and when it was approved.                           | `ConnectedApplicationsSection` |
| [`DisconnectDialog`](disconnect-dialog.tsx)                          | The confirmation for one approval. Opening focuses Cancel.                                          | `ConnectedApplicationsSection` |

### Connecting a client

| Component                           | What it is                                                                                                           | Used by           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------- |
| [`ConsentForm`](consent-form.tsx)   | The client's name, one checkbox per requested permission, Allow and Deny. Both stay available with nothing selected. | `oauth-authorize` |
| [`ConsentError`](consent-error.tsx) | The consent screen's error view, in one alert region.                                                                | `oauth-authorize` |

### Signing in and up

| Component                                               | What it is                                                                                 | Used by                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| [`AuthenticationPage`](authentication-page.tsx)         | The shell the three pages share. `sm:` (640 px) is its one breakpoint.                     | `sign-in`, `create-account`, `development-sign-in` |
| [`PasskeySignIn`](passkey-sign-in.tsx)                  | The three steps in order, and how they ended. It never throws.                             | `sign-in`                                          |
| [`CreateAccountForm`](create-account-form.tsx)          | Name, invite code and the passkey ceremony, and what to show for a result with no session. | `create-account`                                   |
| [`DevelopmentSignInForm`](development-sign-in-form.tsx) | A plain form that works without JavaScript. Development builds only.                       | `development-sign-in`                              |

### Errors

| Component                                      | What it is                                                       | Used by             |
| ---------------------------------------------- | ---------------------------------------------------------------- | ------------------- |
| [`RootErrorBoundary`](root-error-boundary.tsx) | Turns a thrown response or error into a status and a request id. | `root`              |
| [`ErrorPage`](error-page.tsx)                  | The page for one status, with the short request id.              | `RootErrorBoundary` |

### Not components

[`use-settled-submission.ts`](use-settled-submission.ts) is a hook that sits here because only these components use it. Hooks and helpers that several places share go in [`library/`](../library/).

## Adding one

1. Check [`@narrowleaf/components`](../../../../packages/components/README.md) first. A button, field, label, notice or menu is already there.
2. Name the file and the component in full words, in kebab-case on disk ([0011](../../../../documentation/decisions/0011-kebab-case-names-and-full-words.md)), with a named export and no `index` file.
3. Use theme roles (`primary`, `muted-foreground`, `border`), never raw colours, and keep touch targets at 44 px ([0024](../../../../documentation/decisions/0024-accessibility-target-and-checks.md)).
4. Make the form work without JavaScript when it is a form, and keep what the person typed when a save fails.
5. Add the component to its table and to the diagram on this page.
