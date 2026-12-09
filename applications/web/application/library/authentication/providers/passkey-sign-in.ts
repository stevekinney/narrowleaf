import type { StoredPasskey } from "@narrowleaf/storage/owner-store";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext, requestIdContext } from "../../context.ts";
import { callDurableObject } from "../../durable-object-call.ts";
import {
  parseAttemptCookie,
  serializeAttemptCookie,
} from "../attempt-cookie.ts";
import { jsonError } from "../json-response.ts";
import { relyingPartyFor } from "../relying-party.ts";
import { directoryStub, ownerStoreForUser } from "../sign-in.ts";
import type { VerifiedIdentity } from "../provider.ts";

type Context = Readonly<RouterContextProvider>;

// The library and its X.509 and CBOR dependencies take about a second to load, so they load on first
// use, as `passkey-registration.ts` does.
async function webauthn() {
  return await import("@simplewebauthn/server");
}

function services(context: Context) {
  return {
    environment: context.get(cloudflareContext).environment,
    requestId: context.get(requestIdContext),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Discoverable credentials: no user is named before the prompt, so `allowCredentials` is empty. */
export async function startPasskeySignIn(
  request: Request,
  context: Context,
): Promise<Response> {
  const { environment, requestId } = services(context);
  const { generateAuthenticationOptions } = await webauthn();
  const options = await generateAuthenticationOptions({
    rpID: relyingPartyFor(request.url).id,
    userVerification: "preferred",
    allowCredentials: [],
  });
  const directory = directoryStub(environment);
  const { attemptId } = await callDurableObject(
    async () =>
      await directory.createAttempt({
        provider: "passkey",
        purpose: "sign-in",
        challenge: options.challenge,
        details: {},
      }),
    { requestId },
  );
  return Response.json(
    { options },
    {
      headers: { "Set-Cookie": serializeAttemptCookie(attemptId, request.url) },
    },
  );
}

/** Every call that gets this far counts as a try, before anything in the body is read. */
async function takeSignInAttempt(
  request: Request,
  context: Context,
): Promise<{ attemptId: string; challenge: string } | Response> {
  const { environment, requestId } = services(context);
  const attemptId = parseAttemptCookie(request);
  if (attemptId === null) return jsonError(context, "attempt_missing");
  const directory = directoryStub(environment);
  const attempt = await callDurableObject(
    async () => await directory.takeAttempt(attemptId),
    { requestId },
  );
  if ("error" in attempt) {
    return attempt.error === "rate_limited"
      ? jsonError(context, "rate_limited", { retryAfterSeconds: 60 })
      : jsonError(context, attempt.error);
  }
  if (attempt.purpose !== "sign-in") {
    return jsonError(context, "attempt_missing");
  }
  return { attemptId, challenge: attempt.challenge };
}

/** The credential id the person's device claims, or `null` when the body has no usable response. */
async function claimedCredentialId(request: Request): Promise<{
  response: unknown;
  credentialId: string;
} | null> {
  try {
    const body: unknown = await request.json();
    const response = isRecord(body) ? body.response : undefined;
    if (!isRecord(response) || typeof response.id !== "string") return null;
    return { response, credentialId: response.id };
  } catch {
    return null;
  }
}

type Person = {
  userId: string;
  passkey: StoredPasskey;
  displayName: string;
  timeZone: string;
};

/**
 * The only place the user id comes from. A passkey with no profile counts as no passkey at all.
 */
async function findPerson(
  context: Context,
  credentialId: string,
): Promise<Person | null> {
  const { environment, requestId } = services(context);
  const options = { requestId };
  const directory = directoryStub(environment);
  const userId = await callDurableObject(
    async () => await directory.findUser("passkey", credentialId),
    options,
  );
  if (userId === null) return null;
  const store = ownerStoreForUser(environment, userId);
  const passkey = await callDurableObject(
    async () => await store.getPasskey(credentialId),
    options,
  );
  const profile = await callDurableObject(
    async () => await store.getProfile(),
    options,
  );
  if (passkey === null || profile === null) return null;
  return {
    userId,
    passkey,
    displayName: profile.displayName,
    timeZone: profile.timeZone,
  };
}

function isAuthenticationResponse(
  value: unknown,
): value is AuthenticationResponseJSON {
  if (!isRecord(value) || !isRecord(value.response)) return false;
  const { id, rawId, type, clientExtensionResults } = value;
  const { clientDataJSON, authenticatorData, signature } = value.response;
  return (
    typeof id === "string" &&
    typeof rawId === "string" &&
    typeof type === "string" &&
    isRecord(clientExtensionResults) &&
    typeof clientDataJSON === "string" &&
    typeof authenticatorData === "string" &&
    typeof signature === "string"
  );
}

/** The counter to store, or `null` when the response is malformed, fails verification or throws. */
async function verifiedCounter(input: {
  request: Request;
  response: unknown;
  challenge: string;
  passkey: StoredPasskey;
}): Promise<number | null> {
  const { request, response, challenge, passkey } = input;
  if (!isAuthenticationResponse(response)) return null;
  const { id, origin } = relyingPartyFor(request.url);
  try {
    const { verifyAuthenticationResponse } = await webauthn();
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: id,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports,
      },
      requireUserVerification: false,
    });
    return result.verified ? result.authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}

export async function finishPasskeySignIn(
  request: Request,
  context: Context,
): Promise<VerifiedIdentity | Response> {
  const { environment, requestId } = services(context);
  const attempt = await takeSignInAttempt(request, context);
  if (attempt instanceof Response) return attempt;

  const claim = await claimedCredentialId(request);
  if (claim === null) return jsonError(context, "verification_failed");
  const person = await findPerson(context, claim.credentialId);
  if (person === null) return jsonError(context, "unknown_credential");

  const newCounter = await verifiedCounter({
    request,
    response: claim.response,
    challenge: attempt.challenge,
    passkey: person.passkey,
  });
  if (newCounter === null) return jsonError(context, "verification_failed");

  // The finish route runs nothing after `completeSignIn`, so the attempt is spent here. Verification
  // is asynchronous, so two finishes can both get past `takeAttempt`; only the one that claims the
  // row goes on.
  const directory = directoryStub(environment);
  const claimed = await callDurableObject(
    async () => await directory.markAttemptUsed(attempt.attemptId),
    { requestId },
  );
  if (!claimed) return jsonError(context, "attempt_missing");

  const { credentialId } = person.passkey;
  const store = ownerStoreForUser(environment, person.userId);
  await callDurableObject(
    async () => {
      await store.recordPasskeyUse(credentialId, newCounter);
    },
    { requestId },
  );
  return {
    provider: "passkey",
    subject: credentialId,
    displayName: person.displayName,
    timeZone: person.timeZone,
  };
}
