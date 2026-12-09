import { data } from "react-router";
import type { Route } from "./+types/profile-passkey-start";
import { serializeAttemptCookie } from "../library/authentication/attempt-cookie.ts";
import { registrationOptionsFor } from "../library/authentication/passkey-registration.ts";
import { signInRateLimited } from "../library/authentication/rate-limit.ts";
import { directoryStub } from "../library/authentication/sign-in.ts";
import { cloudflareContext, requestIdContext } from "../library/context.ts";
import { callDurableObject } from "../library/durable-object-call.ts";
import { ownerOrNull } from "../library/middleware/session.ts";
import { serverError } from "../library/responses.ts";

/** `POST`: registration options for an extra passkey, for the signed-in person only. */
export async function action({ request, context }: Route.ActionArgs) {
  const { environment } = context.get(cloudflareContext);
  if (await signInRateLimited(request, environment)) {
    return data(
      { error: "rate-limited", retryAfterSeconds: 60 },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  const owner = ownerOrNull(context);
  if (owner === null) return data({ error: "session-ended" }, { status: 401 });

  const { ownerId, ownerStore } = owner;
  const options = { requestId: context.get(requestIdContext) };
  const profile = await callDurableObject(
    () => ownerStore.getProfile(),
    options,
  );
  if (profile === null) throw serverError(context);
  const passkeys = await callDurableObject(
    () => ownerStore.listPasskeys(),
    options,
  );
  const registrationOptions = await registrationOptionsFor({
    request,
    userId: ownerId,
    displayName: profile.displayName,
    excludeCredentials: passkeys.map((passkey) => ({
      id: passkey.credentialId,
    })),
  });
  const directory = directoryStub(environment);
  const { attemptId } = await callDurableObject(
    () =>
      directory.createAttempt({
        provider: "passkey",
        purpose: "add-passkey",
        challenge: registrationOptions.challenge,
        details: { userId: ownerId },
      }),
    options,
  );
  return data(
    { options: registrationOptions },
    {
      headers: { "Set-Cookie": serializeAttemptCookie(attemptId, request.url) },
    },
  );
}
