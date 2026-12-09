import type { ReactNode } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import type { Route } from "./+types/root";
import stylesheet from "./application.css?url";
import { RootErrorBoundary } from "./components/root-error-boundary.tsx";
import { requestIdContext } from "./library/context.ts";
import { developmentGuard } from "./library/middleware/development-guard.ts";
import { originCheck } from "./library/middleware/origin-check.ts";
import { requestIdMiddleware } from "./library/middleware/request-id.ts";
import { sessionMiddleware } from "./library/middleware/session.ts";

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: stylesheet },
];

export const middleware: Route.MiddlewareFunction[] = [
  requestIdMiddleware,
  developmentGuard,
  originCheck,
  sessionMiddleware,
];

export function loader({ context }: Route.LoaderArgs) {
  return { requestId: context.get(requestIdContext) };
}

export function ErrorBoundary() {
  return <RootErrorBoundary />;
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Application() {
  return <Outlet />;
}
