import type { RouterContextProvider } from "react-router";
import { cloudflareContext, requestIdContext } from "../context.ts";
import { callDurableObject } from "../durable-object-call.ts";
import { safeReturnPath } from "../return-path.ts";
import {
  clearAdoptionPausedCookie,
  serializeSessionCookie,
  uuidPattern,
} from "../session-cookie.ts";
import type { VerifiedIdentity } from "./provider.ts";

// Only this file and library/middleware/session.ts call `getByName`
// (documentation/steel-thread-contract.md, "Request pipeline").
export function userForId(environment: Env, userId: string) {
  return environment.OWNER_STORE.getByName(userId);
}

export function directoryStub(environment: Env) {
  return environment.DIRECTORY.getByName("directory");
}

type Input = {
  environment: Env;
  requestId: string;
  identity: VerifiedIdentity;
};

/** The Directory link is the commit point (the contract's "The order of writes across two objects"). */
export async function findOrCreateUser(
  input: Input,
): Promise<{ userId: string } | { error: "unknown_credential" }> {
  const { environment, requestId, identity } = input;
  const options = { requestId };
  const directory = directoryStub(environment);
  const { provider, subject } = identity;
  const existing = await callDurableObject(
    () => directory.findUser(provider, subject),
    options,
  );
  if (existing !== null) return { userId: existing };
  if (!identity.newUser) return { error: "unknown_credential" };

  const { userId } = identity.newUser;
  if (!uuidPattern.test(userId)) throw new Error("invalid_user_id");
  const owner = {
    userId,
    displayName: identity.displayName,
    timeZone: identity.timeZone,
  };
  const user = userForId(environment, userId);
  await callDurableObject(
    () => user.initializeOwner(owner, identity.passkey),
    options,
  );
  const linked = await callDurableObject(
    async () => await directory.linkIdentity(provider, subject, userId),
    options,
  );
  if (!("error" in linked)) return { userId };

  // Two sign-ups raced and the other one won; the object just written is orphaned.
  const winner = await callDurableObject(
    () => directory.findUser(provider, subject),
    options,
  );
  if (winner === null) throw new Error("identity_taken");
  return { userId: winner };
}

type SignInOptions = { request: Request; returnPath: string | null };

/** A successful sign-in ends the pause that signing out sets (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md). */
function resumeAdoptionCookies(): string[] {
  return import.meta.env.DEV ? [clearAdoptionPausedCookie()] : [];
}

export async function completeSignIn(
  identity: VerifiedIdentity,
  context: Readonly<RouterContextProvider>,
  { request, returnPath }: SignInOptions,
): Promise<
  | {
      ownerId: string;
      setCookie: string;
      extraSetCookies: string[];
      redirectTo: string;
    }
  | { error: "unknown_credential" }
> {
  const { environment } = context.get(cloudflareContext);
  const requestId = context.get(requestIdContext);
  const found = await findOrCreateUser({ environment, requestId, identity });
  if ("error" in found) return found;

  const user = userForId(environment, found.userId);
  const session = await callDurableObject(() => user.createSession(), {
    requestId,
  });
  return {
    ownerId: found.userId,
    setCookie: serializeSessionCookie(
      { userId: found.userId, ...session },
      request.url,
    ),
    extraSetCookies: resumeAdoptionCookies(),
    redirectTo: safeReturnPath(returnPath, request.url),
  };
}
