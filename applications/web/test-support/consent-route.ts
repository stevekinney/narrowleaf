import {
  AuthorizationError,
  type AuthRequest,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import type { User } from "@narrowleaf/storage/user";
import { createElement, type FunctionComponent } from "react";
import { renderToReadableStream } from "react-dom/server";
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
  useLoaderData,
  type ActionFunction,
  type LoaderFunction,
  type RouteObject,
} from "react-router";
import { vi } from "vitest";
import {
  oauthContext,
  ownerIdContext,
  sessionIdContext,
  userContext,
} from "../application/library/context.ts";
import Authorize, {
  action,
  loader,
} from "../application/routes/oauth-authorize.tsx";
import { redirectUri } from "./oauth-client.ts";
import { testContext } from "./signed-in-person.ts";

// The consent route's own loader, action and component run through React Router's static handler,
// with a stand-in for the provider's helpers. The person's store, the pending consent in it and the
// binding cookie stay real, so a test can fail one store call or leave out the session.

/** Like the provider, refuses a request with no query: the action's own re-render of the loader has none. */
function authRequestFrom(request: Request): AuthRequest {
  const query = new URL(request.url).searchParams;
  if (!query.has("client_id")) {
    throw new AuthorizationError("invalid_request", {
      description: "No client.",
    });
  }
  return {
    responseType: "code",
    clientId: query.get("client_id") ?? "",
    redirectUri: query.get("redirect_uri") ?? "",
    scope: (query.get("scope") ?? "").split(" "),
    state: query.get("state") ?? "",
    codeChallenge: query.get("code_challenge") ?? "",
    codeChallengeMethod: "S256",
    resource: query.get("resource") ?? "",
  };
}

export function fakeProvider() {
  const completeAuthorization = vi.fn(() =>
    Promise.resolve({ redirectTo: `${redirectUri}?code=fake&state=state-123` }),
  );
  const helpers = {
    parseAuthRequest: (request: Request) =>
      Promise.resolve().then(() => authRequestFrom(request)),
    lookupClient: () => Promise.resolve({ clientName: "Claude Code" }),
    completeAuthorization,
  };
  return { oauth: helpers as unknown as OAuthHelpers, completeAuthorization };
}

/** The route's component takes `loaderData` as a property, which React Router passes in the browser build. */
function Screen() {
  const loaderData: unknown = useLoaderData();
  return createElement(
    Authorize as unknown as FunctionComponent<{ loaderData: unknown }>,
    { loaderData },
  );
}

const routes: RouteObject[] = [
  {
    id: "routes/oauth-authorize",
    path: "/authorize",
    loader: loader as unknown as LoaderFunction,
    action: action as unknown as ActionFunction,
    Component: Screen,
  },
];

/** Runs one request through the route and renders what the browser would get. */
export async function runConsentRoute(
  request: Request,
  setup: {
    ownerId: string;
    store: unknown;
    oauth: OAuthHelpers;
    /** The verified session id; leave out for a person with no session. */
    sessionId?: string;
  },
) {
  const context = testContext();
  context.set(ownerIdContext, setup.ownerId);
  context.set(userContext, setup.store as DurableObjectStub<User>);
  context.set(oauthContext, setup.oauth);
  if (setup.sessionId !== undefined) {
    context.set(sessionIdContext, setup.sessionId);
  }
  const result = await createStaticHandler(routes).query(request, {
    requestContext: context,
  });
  if (result instanceof Response) {
    return {
      status: result.status,
      location: result.headers.get("Location"),
      html: "",
    };
  }
  const stream = await renderToReadableStream(
    createElement(StaticRouterProvider, {
      router: createStaticRouter(routes, result),
      context: result,
      hydrate: false,
    }),
  );
  const html = (await new Response(stream).text()).replaceAll("&#x27;", "'");
  return { status: result.statusCode, location: null, html };
}
