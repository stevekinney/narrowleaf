import type { OwnerStore } from "@narrowleaf/storage/owner-store";
import type { MiddlewareFunction, RouterContextProvider } from "react-router";
import { redirect } from "react-router";
import {
  cloudflareContext,
  ownerIdContext,
  ownerStoreContext,
  requestIdContext,
  sessionEndedContext,
} from "../context.ts";
import { callDurableObject } from "../durable-object-call.ts";
import {
  clearSessionCookie,
  hasSessionCookie,
  parseSessionCookie,
  sessionCookieName,
} from "../session-cookie.ts";

type Context = Readonly<RouterContextProvider>;
type Owner = { ownerId: string; ownerStore: DurableObjectStub<OwnerStore> };

/** The development-user issue fills this in (documentation/decisions/0007-development-user.md). */
export const adoptDevelopmentUser: (
  context: Context,
  request: Request,
) => Promise<Owner | null> = () => Promise.resolve(null);

/**
 * Asks the Directory first, so a forged user id never opens an `OwnerStore`
 * (documentation/decisions/0027-hand-written-sessions.md).
 */
async function findValidSession(
  context: Context,
  request: Request,
): Promise<Owner | null> {
  const session = parseSessionCookie(request);
  if (session === null) return null;
  const { environment } = context.get(cloudflareContext);
  const options = { requestId: context.get(requestIdContext) };
  const directory = environment.DIRECTORY.getByName("directory");
  const known = await callDurableObject(
    () => directory.hasUser(session.userId),
    options,
  );
  if (!known) return null;
  const ownerStore = environment.OWNER_STORE.getByName(session.userId);
  const verified = await callDurableObject(
    () => ownerStore.verifySession(session.sessionId, session.secret),
    options,
  );
  return verified ? { ownerId: session.userId, ownerStore } : null;
}

function setOwner(context: Context, owner: Owner): void {
  context.set(ownerIdContext, owner.ownerId);
  context.set(ownerStoreContext, owner.ownerStore);
}

function setsSessionCookie(response: Response, name: string): boolean {
  return response.headers
    .getSetCookie()
    .some((cookie) => cookie.startsWith(`${name}=`));
}

function withClearedCookie(response: Response, requestUrl: string): Response {
  if (setsSessionCookie(response, sessionCookieName(requestUrl))) {
    return response;
  }
  // A redirect or an error from `fetch` can have immutable headers, so copy it.
  const copy = new Response(response.body, response);
  copy.headers.append("Set-Cookie", clearSessionCookie(requestUrl));
  return copy;
}

export const sessionMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const valid = await findValidSession(context, request);
  const owner = valid ?? (await adoptDevelopmentUser(context, request));
  if (owner !== null) setOwner(context, owner);
  const ended = valid === null && hasSessionCookie(request);
  if (ended) context.set(sessionEndedContext, true);
  const response = await next();
  return ended ? withClearedCookie(response, request.url) : response;
};

/** Middleware sees `request.url` with its `.data` suffix, so the stripping is load-bearing: `return` must be the document path. */
function ownPath(request: Request): string {
  const url = new URL(request.url);
  let path = url.pathname;
  if (path.endsWith("/_.data")) path = path.slice(0, -"_.data".length);
  else if (path.endsWith(".data")) path = path.slice(0, -".data".length);
  url.searchParams.delete("_routes");
  const query = url.searchParams.toString();
  return query === "" ? path : `${path}?${query}`;
}

function refererPath(request: Request): string | null {
  const referer = request.headers.get("Referer");
  if (referer === null) return null;
  try {
    const url = new URL(referer);
    if (url.origin !== new URL(request.url).origin) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

function signInLocation(context: Context, request: Request): string {
  const isRead = request.method === "GET" || request.method === "HEAD";
  const returnPath = isRead ? ownPath(request) : refererPath(request);
  const parts: string[] = [];
  if (returnPath !== null) {
    parts.push(`return=${encodeURIComponent(returnPath)}`);
  }
  if (context.get(sessionEndedContext)) parts.push("notice=session-ended");
  return parts.length === 0 ? "/sign-in" : `/sign-in?${parts.join("&")}`;
}

export function ownerOrNull(context: Context): Owner | null {
  const ownerId = context.get(ownerIdContext);
  const ownerStore = context.get(ownerStoreContext);
  return ownerId === null || ownerStore === null
    ? null
    : { ownerId, ownerStore };
}

/** Never returns a 401: a document request, a client navigation and a `.data` request all follow the redirect. */
export function requireOwner(context: Context, request: Request): Owner {
  const owner = ownerOrNull(context);
  if (owner !== null) return owner;
  throw redirect(signInLocation(context, request));
}
