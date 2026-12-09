import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import type { User } from "@narrowleaf/storage/user";
import type { RouterContextProvider } from "react-router";
import { findOrCreateUser, userForId } from "../authentication/sign-in.ts";
import { cloudflareContext, requestIdContext } from "../context.ts";
import { developmentUserName } from "../development-user.ts";
import { isLocalDevelopmentHost } from "../local-host.ts";
import { serverError } from "../responses.ts";
import { hasAdoptionPausedCookie } from "../session-cookie.ts";

type Context = Readonly<RouterContextProvider>;
type Owner = { ownerId: string; user: DurableObjectStub<User> };

function isLocalHost(request: Request): boolean {
  return isLocalDevelopmentHost(new URL(request.url).hostname);
}

/**
 * Signs a request in as the development user without a cookie or a session, in development builds on
 * loopback and `.narrowleaf.localhost` names only
 * (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md). A valid cookie is
 * checked first by the session middleware, so it always wins.
 */
export async function adoptDevelopmentUser(
  context: Context,
  request: Request,
): Promise<Owner | null> {
  if (!import.meta.env.DEV) return null;
  if (hasAdoptionPausedCookie(request) || !isLocalHost(request)) return null;
  const { environment } = context.get(cloudflareContext);
  const name = normalizeDisplayName(developmentUserName(environment));
  if (!name.ok) return null;

  const identity = {
    provider: "development",
    subject: name.displayName,
    displayName: name.displayName,
    timeZone: "UTC",
    newUser: { userId: crypto.randomUUID() },
  };
  const found = await findOrCreateUser({
    environment,
    requestId: context.get(requestIdContext),
    identity,
  });
  // `findOrCreateUser` only fails without `newUser`, which is always passed here.
  if ("error" in found) throw serverError(context);
  return {
    ownerId: found.userId,
    user: userForId(environment, found.userId),
  };
}
