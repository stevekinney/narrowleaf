import { normalizeDisplayName } from "@narrowleaf/domain/normalize-display-name";
import { normalizeTimeZone } from "@narrowleaf/domain/time-zone";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext, requestIdContext } from "../../context.ts";
import { callDurableObject } from "../../durable-object-call.ts";
import { displayNameErrorMessage } from "../../display-name-errors.ts";
import {
  parseAttemptCookie,
  serializeAttemptCookie,
} from "../attempt-cookie.ts";
import { inviteCodeErrorMessage, inviteCodeMatches } from "../invite-code.ts";
import { jsonError, jsonFieldErrors } from "../json-response.ts";
import { passkeyName } from "../passkey-name.ts";
import {
  registrationOptionsFor,
  toNewPasskey,
  verifyRegistration,
} from "../passkey-registration.ts";
import type { SignInProvider, VerifiedIdentity } from "../provider.ts";
import { finishPasskeySignIn, startPasskeySignIn } from "./passkey-sign-in.ts";
import { signInRateLimited } from "../rate-limit.ts";
import { directoryStub } from "../sign-in.ts";

type Context = Readonly<RouterContextProvider>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function services(context: Context) {
  return {
    environment: context.get(cloudflareContext).environment,
    requestId: context.get(requestIdContext),
  };
}

/** Reads from a clone so the sign-up and sign-in paths can parse the original body themselves. */
async function purposeOfForm(request: Request): Promise<string | undefined> {
  try {
    const purpose = (await request.clone().formData()).get("purpose");
    return typeof purpose === "string" ? purpose : undefined;
  } catch {
    return undefined;
  }
}

async function purposeOfJson(request: Request): Promise<string | undefined> {
  try {
    const body: unknown = await request.clone().json();
    return isRecord(body) && typeof body.purpose === "string"
      ? body.purpose
      : undefined;
  } catch {
    return undefined;
  }
}

function rejectSignUp(
  name: ReturnType<typeof normalizeDisplayName>,
  inviteOk: boolean,
  rawName: string,
): Response {
  const fieldErrors: Record<string, string> = {};
  if (!name.ok) fieldErrors.displayName = displayNameErrorMessage(name.error);
  if (!inviteOk) fieldErrors.inviteCode = inviteCodeErrorMessage;
  return jsonFieldErrors(fieldErrors, { displayName: rawName });
}

async function startSignUp(
  request: Request,
  context: Context,
): Promise<Response> {
  const { environment, requestId } = services(context);
  const form = await request.formData();
  const rawName = textOf(form.get("displayName"));
  const name = normalizeDisplayName(rawName);
  const inviteOk = await inviteCodeMatches(
    textOf(form.get("inviteCode")),
    environment,
  );
  if (!name.ok || !inviteOk) return rejectSignUp(name, inviteOk, rawName);

  const userId = crypto.randomUUID();
  const options = await registrationOptionsFor({
    request,
    userId,
    displayName: name.displayName,
  });
  const directory = directoryStub(environment);
  const { attemptId } = await callDurableObject(
    () =>
      directory.createAttempt({
        provider: "passkey",
        purpose: "sign-up",
        challenge: options.challenge,
        details: {
          userId,
          displayName: name.displayName,
          timeZone: normalizeTimeZone(textOf(form.get("timeZone"))),
        },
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

/** The attempt's saved details, or `null` when one is missing (never, for an attempt this file made). */
function signUpDetails(
  details: Record<string, string>,
): { userId: string; displayName: string; timeZone: string } | null {
  const { userId, displayName, timeZone } = details;
  if (userId === undefined || displayName === undefined) return null;
  if (timeZone === undefined) return null;
  return { userId, displayName, timeZone };
}

async function takeSignUpAttempt(request: Request, context: Context) {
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
  const details = signUpDetails(attempt.details);
  if (attempt.purpose !== "sign-up" || details === null) {
    return jsonError(context, "attempt_missing");
  }
  return { attemptId, challenge: attempt.challenge, details };
}

async function finishSignUp(
  request: Request,
  context: Context,
): Promise<VerifiedIdentity | Response> {
  const { environment, requestId } = services(context);
  const body: unknown = await request.json();
  if (!isRecord(body) || !("response" in body)) {
    return jsonError(context, "verification_failed");
  }
  const inviteOk = await inviteCodeMatches(
    textOf(body.inviteCode),
    environment,
  );
  if (!inviteOk) {
    return jsonFieldErrors({ inviteCode: inviteCodeErrorMessage }, {});
  }

  const attempt = await takeSignUpAttempt(request, context);
  if (attempt instanceof Response) return attempt;
  const registrationInfo = await verifyRegistration({
    request,
    response: body.response,
    expectedChallenge: attempt.challenge,
  });
  if (registrationInfo === null) {
    return jsonError(context, "verification_failed");
  }

  // The finish route runs nothing after `completeSignIn`, so the attempt is spent here: a replay
  // of this response can't mint a second session. Verification above is asynchronous, so two
  // finishes can both get past `takeAttempt`; only the one that claims the row goes on.
  const directory = directoryStub(environment);
  const claimed = await callDurableObject(
    async () => await directory.markAttemptUsed(attempt.attemptId),
    { requestId },
  );
  if (!claimed) return jsonError(context, "attempt_missing");
  const { userId, displayName, timeZone } = attempt.details;
  return {
    provider: "passkey",
    subject: registrationInfo.credential.id,
    displayName,
    timeZone: normalizeTimeZone(timeZone),
    newUser: { userId },
    passkey: toNewPasskey({
      registrationInfo,
      name: passkeyName(registrationInfo.aaguid),
      lastUsedAt: Date.now(),
    }),
  };
}

async function limited(request: Request, context: Context): Promise<boolean> {
  const { environment } = services(context);
  return await signInRateLimited(request, environment);
}

export const passkeyProvider: SignInProvider = {
  name: "passkey",

  async start(request, context) {
    if (await limited(request, context)) {
      return jsonError(context, "rate_limited", { retryAfterSeconds: 60 });
    }
    switch (await purposeOfForm(request)) {
      case "sign-up":
        return await startSignUp(request, context);
      case "sign-in":
        return await startPasskeySignIn(request, context);
      default:
        return jsonError(context, "unsupported_purpose");
    }
  },

  async finish(request, context) {
    if (await limited(request, context)) {
      return jsonError(context, "rate_limited", { retryAfterSeconds: 60 });
    }
    switch (await purposeOfJson(request)) {
      case "sign-up":
        return await finishSignUp(request, context);
      case "sign-in":
        return await finishPasskeySignIn(request, context);
      default:
        return jsonError(context, "unsupported_purpose");
    }
  },
};
