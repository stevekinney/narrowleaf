import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import type { OwnerStore } from "@narrowleaf/storage/owner-store";
import type { RouterContextProvider } from "react-router";
import {
  findOrCreateUser,
  ownerStoreForUser,
} from "../authentication/sign-in.ts";
import { cloudflareContext, requestIdContext } from "../context.ts";
import { developmentUserName } from "../development-user.ts";
import { serverError } from "../responses.ts";
import { hasAdoptionPausedCookie } from "../session-cookie.ts";

type Context = Readonly<RouterContextProvider>;
type Owner = { ownerId: string; ownerStore: DurableObjectStub<OwnerStore> };

const localHosts = new Set(["localhost", "127.0.0.1"]);

function isLocalHost(request: Request): boolean {
  return localHosts.has(new URL(request.url).hostname);
}

/**
 * Signs a request in as the development user without a cookie or a session, in development builds on
 * localhost only (documentation/decisions/0007-development-user.md). A valid cookie is checked first
 * by the session middleware, so it always wins.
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
    ownerStore: ownerStoreForUser(environment, found.userId),
  };
}
