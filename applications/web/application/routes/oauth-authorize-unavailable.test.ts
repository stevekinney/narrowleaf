import {
  AuthorizationError,
  type AuthRequest,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { runInDurableObject } from "cloudflare:test";
import { env as environment } from "cloudflare:workers";
import { createElement, type FunctionComponent } from "react";
import { renderToReadableStream } from "react-dom/server";
import {
  createStaticHandler,
  type ActionFunction,
  type LoaderFunction,
  createStaticRouter,
  StaticRouterProvider,
  useLoaderData,
  type RouteObject,
} from "react-router";
import { expect, test, vi } from "vitest";
import {
  authorizeUrl,
  openConsent,
  pkcePair,
  redirectUri,
  registerClient,
  secureOrigin,
} from "../../test-support/oauth-client.ts";
import {
  createSignedInPerson,
  testContext,
} from "../../test-support/signed-in-person.ts";
import {
  ownerIdContext,
  oauthContext,
  userContext,
} from "../library/context.ts";
import Authorize, { action, loader } from "./oauth-authorize.tsx";

// The Worker path can't make a Durable Object call fail, so these run the route's own loader,
// action and component through React Router's static handler, with a store that fails one call and
// a stand-in for the provider's helpers. Everything else is real: the person's store, the pending
// consent in it and the binding cookie.
const unavailableMessage = "Couldn’t connect. Start again in your client.";

type Failing =
  | "createPendingConsent"
  | "peekPendingConsent"
  | "approvePendingConsent"
  | "consumePendingConsent";

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

function overloaded(): Promise<never> {
  return Promise.reject(
    Object.assign(new Error("busy"), { retryable: true, overloaded: true }),
  );
}

function storeThatFails(ownerId: string, method: Failing, error = overloaded) {
  return new Proxy(storeFor(ownerId), {
    get(target, property) {
      if (property === method) return error;
      return Reflect.get(target, property) as unknown;
    },
  });
}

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

function fakeProvider() {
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
async function run(
  request: Request,
  setup: { ownerId: string; store: unknown; oauth: OAuthHelpers },
) {
  const context = testContext();
  context.set(ownerIdContext, setup.ownerId);
  context.set(userContext, setup.store as ReturnType<typeof storeFor>);
  context.set(oauthContext, setup.oauth);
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

async function openFor(scope = "mcp:read mcp:capture") {
  const person = await createSignedInPerson({ origin: secureOrigin });
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const url = authorizeUrl({ clientId, challenge, scope });
  const consent = await openConsent(url, person.cookie);
  return { person, url, consent };
}

function consentPost(
  consent: { cookie: string; reference: string | null },
  fields: { decision: "allow" | "deny"; scopes: string[] },
) {
  const body = new URLSearchParams({
    reference: consent.reference ?? "",
    clientName: "Claude Code",
    decision: fields.decision,
  });
  for (const scope of ["mcp:read", "mcp:capture"]) {
    body.append("requested", scope);
  }
  for (const scope of fields.scopes) body.append("scope", scope);
  return new Request(`${secureOrigin}/authorize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: consent.cookie,
      Origin: secureOrigin,
    },
    body,
  });
}

function pendingCount(ownerId: string): Promise<number> {
  return runInDurableObject(
    storeFor(ownerId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>(
          "SELECT count(*) AS total FROM mcp_pending_consents",
        )
        .one().total,
  );
}

function checkedBoxes(html: string): string[] {
  return [...html.matchAll(/<input[^>]*name="scope"[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => tag.includes('checked=""'))
    .map((tag) => /value="([^"]+)"/.exec(tag)?.[1] ?? "");
}

test("when the store is unavailable as the consent opens, the error view says so and nothing is stored", async () => {
  const person = await createSignedInPerson({ origin: secureOrigin });
  const clientId = await registerClient();
  const { challenge } = await pkcePair();
  const { oauth } = fakeProvider();
  const result = await run(
    new Request(authorizeUrl({ clientId, challenge }), {
      headers: { Cookie: person.cookie },
    }),
    {
      ownerId: person.ownerId,
      store: storeThatFails(person.ownerId, "createPendingConsent"),
      oauth,
    },
  );
  expect(result.status).toBe(503);
  expect(result.html).toContain(unavailableMessage);
  expect(result.html).toContain('role="alert"');
  expect(result.html).not.toContain('name="reference"');
  expect(await pendingCount(person.ownerId)).toBe(0);
});

test("when the store is unavailable as Allow is read, the screen stays with the selection and the request stays live", async () => {
  const { person, consent } = await openFor();
  const { oauth, completeAuthorization } = fakeProvider();
  const failed = await run(
    consentPost(consent, { decision: "allow", scopes: ["mcp:read"] }),
    {
      ownerId: person.ownerId,
      store: storeThatFails(person.ownerId, "peekPendingConsent"),
      oauth,
    },
  );
  expect(failed.status).toBe(503);
  expect(failed.html).toContain("Connect <span");
  expect(failed.html).toContain(unavailableMessage);
  expect(failed.html).toContain(
    `name="reference" value="${consent.reference ?? ""}"`,
  );
  expect(checkedBoxes(failed.html)).toEqual(["mcp:read"]);
  expect(failed.html).toContain("Add items to your Inbox");
  expect(completeAuthorization).not.toHaveBeenCalled();
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);

  // The same form answered again, with the store back, is granted.
  const retried = await run(
    consentPost(consent, { decision: "allow", scopes: ["mcp:read"] }),
    { ownerId: person.ownerId, store: storeFor(person.ownerId), oauth },
  );
  expect(retried.status).toBe(302);
  expect(completeAuthorization).toHaveBeenCalledOnce();
});

test("when Allow fails before it consumes the request, the screen stays and the retry is granted", async () => {
  const { person, consent } = await openFor();
  const { oauth, completeAuthorization } = fakeProvider();
  const failed = await run(
    consentPost(consent, { decision: "allow", scopes: ["mcp:capture"] }),
    {
      ownerId: person.ownerId,
      store: storeThatFails(person.ownerId, "approvePendingConsent"),
      oauth,
    },
  );
  expect(failed.status).toBe(503);
  expect(failed.html).toContain(unavailableMessage);
  expect(checkedBoxes(failed.html)).toEqual(["mcp:capture"]);
  expect(await pendingCount(person.ownerId)).toBe(1);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
  expect(completeAuthorization).not.toHaveBeenCalled();

  const retried = await run(
    consentPost(consent, { decision: "allow", scopes: ["mcp:capture"] }),
    { ownerId: person.ownerId, store: storeFor(person.ownerId), oauth },
  );
  expect(retried.status).toBe(302);
  const [grant] = await storeFor(person.ownerId).listMcpGrants();
  expect(grant?.scopes).toEqual(["mcp:capture"]);
  expect(await pendingCount(person.ownerId)).toBe(0);
});

test("when Deny fails before it consumes the request, the screen stays and no redirect is sent", async () => {
  const { person, consent } = await openFor();
  const { oauth } = fakeProvider();
  const failed = await run(
    consentPost(consent, { decision: "deny", scopes: ["mcp:read"] }),
    {
      ownerId: person.ownerId,
      store: storeThatFails(person.ownerId, "consumePendingConsent"),
      oauth,
    },
  );
  expect(failed.status).toBe(503);
  expect(failed.html).toContain(unavailableMessage);
  expect(failed.html).toContain("Deny");
  expect(await pendingCount(person.ownerId)).toBe(1);

  const retried = await run(
    consentPost(consent, { decision: "deny", scopes: [] }),
    { ownerId: person.ownerId, store: storeFor(person.ownerId), oauth },
  );
  expect(retried.status).toBe(302);
  expect(retried.location).toContain("error=access_denied");
  expect(await pendingCount(person.ownerId)).toBe(0);
});

test("a failure that isn't temporary still reaches the error page", async () => {
  const { person, consent } = await openFor();
  const { oauth } = fakeProvider();
  const broken = storeThatFails(person.ownerId, "peekPendingConsent", () =>
    Promise.reject(new Error("boom")),
  );
  const result = await run(
    consentPost(consent, { decision: "allow", scopes: ["mcp:read"] }),
    { ownerId: person.ownerId, store: broken, oauth },
  );
  expect(result.status).toBe(500);
  expect(result.html).not.toContain(unavailableMessage);
  expect(await storeFor(person.ownerId).listMcpGrants()).toEqual([]);
});
