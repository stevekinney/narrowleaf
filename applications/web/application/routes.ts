import {
  index,
  layout,
  route,
  type RouteConfig,
} from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  layout("routes/signed-in.tsx", [route("inbox", "routes/inbox.tsx")]),
  route("sign-out", "routes/sign-out.tsx"),
  route("create-account", "routes/create-account.tsx"),
  route("sign-in", "routes/sign-in.tsx"),
  route("auth/:provider/start", "routes/authentication-start.tsx"),
  route("auth/:provider/finish", "routes/authentication-finish.tsx"),
  route("sign-in/development", "routes/development-sign-in.tsx"),
  route("development/seed", "routes/development-seed.tsx"),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
