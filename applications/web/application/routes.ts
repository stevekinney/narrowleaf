import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("sign-out", "routes/sign-out.tsx"),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
