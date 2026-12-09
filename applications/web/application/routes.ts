import {
  index,
  layout,
  route,
  type RouteConfig,
} from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  layout("routes/signed-in.tsx", [
    route("inbox", "routes/inbox.tsx"),
    route("inbox/done", "routes/done.tsx"),
    route("inbox/:taskId/clarify", "routes/clarify.tsx"),
    route("focus", "routes/focus.tsx"),
    route("profile", "routes/profile.tsx"),
    route(
      "profile/connected-applications/:grantId",
      "routes/profile-disconnect.tsx",
    ),
  ]),
  // JSON resource routes stay outside the layout, whose loader would redirect a signed-out request
  // instead of answering 401.
  route("inbox/updates", "routes/inbox-updates.ts"),
  route("profile/passkeys/start", "routes/profile-passkey-start.tsx"),
  route("profile/passkeys/finish", "routes/profile-passkey-finish.tsx"),
  // The OAuth consent screen. The provider hands `/authorize` to React Router
  // (documentation/decisions/0034-scope-and-revoke-mcp-client-grants.md).
  route("authorize", "routes/oauth-authorize.tsx"),
  route("sign-out", "routes/sign-out.tsx"),
  route("create-account", "routes/create-account.tsx"),
  route("sign-in", "routes/sign-in.tsx"),
  route("auth/:provider/start", "routes/authentication-start.tsx"),
  route("auth/:provider/finish", "routes/authentication-finish.tsx"),
  route("sign-in/development", "routes/development-sign-in.tsx"),
  route("development/seed", "routes/development-seed.tsx"),
  route("development/remote-capture", "routes/development-remote-capture.ts"),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
