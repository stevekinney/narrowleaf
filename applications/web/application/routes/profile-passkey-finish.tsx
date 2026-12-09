import { data } from "react-router";
import type { Route } from "./+types/profile-passkey-finish";
import {
  attemptCookieName,
  parseAttemptCookie,
} from "../library/authentication/attempt-cookie.ts";
import { jsonError } from "../library/authentication/json-response.ts";
import { passkeyName } from "../library/authentication/passkey-name.ts";
import {
  toNewPasskey,
  verifyRegistration,
} from "../library/authentication/passkey-registration.ts";
import { signInRateLimited } from "../library/authentication/rate-limit.ts";
import { directoryStub } from "../library/authentication/sign-in.ts";
import { cloudflareContext, requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { ownerOrNull } from "../library/middleware/session.ts";

type Context = Route.ActionArgs["context"];
type Owner = NonNullable<ReturnType<typeof ownerOrNull>>;

function rateLimited() {
  return data(
    { error: "rate-limited", retryAfterSeconds: 60 },
    { status: 429, headers: { "Retry-After": "60" } },
  );
}

function alreadyRegistered() {
  return data({ error: "already_registered" }, { status: 409 });
}

/** Ends the attempt's cookie with the same name and flags `start` set it with. */
function clearedAttemptCookie(requestUrl: string): string {
  const name = attemptCookieName(requestUrl);
  const secure = name.startsWith("__Host-") ? "; Secure" : "";
  return `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

/** The attempt this person started: one for adding a passkey, with their own id in it. */
async function takeOwnAttempt(
  request: Request,
  context: Context,
  ownerId: string,
) {
  const attemptId = parseAttemptCookie(request);
  if (attemptId === null) return jsonError(context, "attempt_missing");
  const { environment } = context.get(cloudflareContext);
  const directory = directoryStub(environment);
  const attempt = await callDurableObject(
    async () => await directory.takeAttempt(attemptId),
    { requestId: context.get(requestIdContext) },
  );
  if ("error" in attempt) {
    return attempt.error === "rate_limited"
      ? rateLimited()
      : jsonError(context, attempt.error);
  }
  if (attempt.purpose !== "add-passkey" || attempt.details.userId !== ownerId) {
    return jsonError(context, "attempt_missing");
  }
  return { attemptId, challenge: attempt.challenge };
}

async function responseOf(request: Request): Promise<unknown> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null && "response" in body
      ? body.response
      : undefined;
  } catch {
    return undefined;
  }
}

/** Best effort: a refusal (the only passkey, say) or a failure leaves the row, and nothing else is done. */
async function rollBack(owner: Owner, credentialId: string, context: Context) {
  try {
    await callDurableObject(
      async () => await owner.ownerStore.removePasskey(credentialId),
      { requestId: context.get(requestIdContext) },
    );
  } catch {
    return;
  }
}

/** The `Directory` link is what makes the new passkey sign in, so a failed link takes the row back out. */
async function linkOrRollBack(
  owner: Owner,
  credentialId: string,
  context: Context,
) {
  const { environment } = context.get(cloudflareContext);
  const directory = directoryStub(environment);
  try {
    const linked = await callDurableObject(
      async () =>
        await directory.linkIdentity("passkey", credentialId, owner.ownerId),
      { requestId: context.get(requestIdContext) },
    );
    if (!("error" in linked)) return null;
  } catch (error) {
    await rollBack(owner, credentialId, context);
    throw error;
  }
  await rollBack(owner, credentialId, context);
  return alreadyRegistered();
}

/** `POST`: verifies the new passkey's registration and stores it for the signed-in person. */
export async function action({ request, context }: Route.ActionArgs) {
  const { environment } = context.get(cloudflareContext);
  if (await signInRateLimited(request, environment)) return rateLimited();
  const owner = ownerOrNull(context);
  if (owner === null) return data({ error: "session-ended" }, { status: 401 });

  const attempt = await takeOwnAttempt(request, context, owner.ownerId);
  if (!("attemptId" in attempt)) return attempt;
  const registrationInfo = await verifyRegistration({
    request,
    response: await responseOf(request),
    expectedChallenge: attempt.challenge,
  });
  if (registrationInfo === null) {
    return jsonError(context, "verification_failed");
  }

  const options = { requestId: context.get(requestIdContext) };
  const directory = directoryStub(environment);
  const claimed = await callDurableObject(
    async () => await directory.markAttemptUsed(attempt.attemptId),
    options,
  );
  if (!claimed) return jsonError(context, "attempt_missing");

  const credentialId = registrationInfo.credential.id;
  const existing = await callDurableObject(
    async () => await owner.ownerStore.getPasskey(credentialId),
    options,
  );
  if (existing !== null) return alreadyRegistered();
  const passkey = toNewPasskey({
    registrationInfo,
    name: passkeyName(registrationInfo.aaguid),
    lastUsedAt: null,
  });
  await callDurableObject(async () => {
    await owner.ownerStore.addPasskey(passkey);
  }, options);
  const refused = await linkOrRollBack(owner, credentialId, context);
  if (refused !== null) return refused;
  return data(
    { ok: true },
    { headers: { "Set-Cookie": clearedAttemptCookie(request.url) } },
  );
}
