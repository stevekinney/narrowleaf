import { env as environment, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  address,
  attemptRow,
  bodyOf,
  challengeOf,
  countRows,
  defaultBody,
  directory,
  expectFailure,
  failureOf,
  finishRequest,
  inviteCode,
  isRecord,
  origin,
  passkeysOf,
  provider,
  setAttemptColumn,
  signUpFields,
  startedSignUp,
  startRequest,
} from "../../../../test-support/passkey-requests.ts";
import { buildRegistrationResponse } from "../../../../test-support/registration-response.ts";
import { parseSessionCookie } from "../../session-cookie.ts";
import { inviteCodeErrorMessage } from "../invite-code.ts";
import { providerFor } from "../providers.ts";
import { passkeyProvider } from "./passkey.ts";

const attemptCookieName = "__Host-sign-in-attempt";

describe("providerFor", () => {
  it("returns the passkey provider", () => {
    expect(providerFor("passkey")).toBe(passkeyProvider);
  });
});

describe("passkey start, sign-up", () => {
  it("rejects a wrong invite code and creates no attempt", async () => {
    const before = await countRows("sign_in_attempts");
    const response = await provider().start(
      startRequest({ ...signUpFields, inviteCode: "wrong" }),
    );
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toEqual({
      fieldErrors: { inviteCode: inviteCodeErrorMessage },
      values: { displayName: "Alex" },
    });
    expect(await countRows("sign_in_attempts")).toBe(before);
  });

  it("is closed when the secret is unset or empty", async () => {
    for (const secret of [undefined, ""]) {
      const closed = provider({ NARROWLEAF_INVITE_CODE: secret });
      for (const code of [inviteCode, ""]) {
        const response = await closed.start(
          startRequest({ ...signUpFields, inviteCode: code }),
        );
        expect(response.status).toBe(422);
        expect(await bodyOf(response)).toMatchObject({
          fieldErrors: { inviteCode: inviteCodeErrorMessage },
        });
      }
    }
  });

  it("asks for a display name", async () => {
    const response = await provider().start(
      startRequest({ ...signUpFields, displayName: "   " }),
    );
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toEqual({
      fieldErrors: { displayName: "Enter a display name." },
      values: { displayName: "   " },
    });
  });

  it("reports both errors when both fail", async () => {
    const response = await provider().start(
      startRequest({ ...signUpFields, displayName: "", inviteCode: "wrong" }),
    );
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toMatchObject({
      fieldErrors: {
        displayName: "Enter a display name.",
        inviteCode: inviteCodeErrorMessage,
      },
    });
  });

  it("start with displayName as a File gets the required-field error", async () => {
    const file = new File(["Alex"], "name.txt");
    const response = await provider().start(
      startRequest({ ...signUpFields, displayName: file }),
    );
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toEqual({
      fieldErrors: { displayName: "Enter a display name." },
      values: { displayName: "" },
    });
  });

  it("issues options and sets the attempt cookie", async () => {
    const { options, cookie } = await startedSignUp();
    expect(options).toMatchObject({
      rp: { id: "example.com" },
      user: { name: "Alex" },
      authenticatorSelection: { residentKey: "required" },
      pubKeyCredParams: [{ alg: -7 }, { alg: -257 }],
    });
    expect(cookie.startsWith(`${attemptCookieName}=`)).toBe(true);
  });

  it("stores the attempt with the challenge and the details, but no invite code", async () => {
    const { attemptId, options } = await startedSignUp();
    const row = await attemptRow(attemptId);
    expect(row.challenge).toBe(challengeOf(options));
    const details: unknown = JSON.parse(row.details);
    if (!isRecord(details)) throw new Error("details are not an object");
    expect(Object.keys(details).toSorted()).toEqual([
      "displayName",
      "timeZone",
      "userId",
    ]);
    expect(details).toMatchObject({
      displayName: "Alex",
      timeZone: "Europe/Paris",
    });
    const user = isRecord(options) ? options.user : undefined;
    const handle = isRecord(user) ? user.id : undefined;
    if (typeof handle !== "string") throw new Error("no user handle");
    const decoded = atob(handle.replaceAll("-", "+").replaceAll("_", "/"));
    expect(details.userId).toBe(decoded);
  });

  it("stores a time zone that isn't one as UTC", async () => {
    const { attemptId } = await startedSignUp({
      ...signUpFields,
      timeZone: "Not/AZone",
    });
    const details: unknown = JSON.parse((await attemptRow(attemptId)).details);
    expect(details).toMatchObject({ timeZone: "UTC" });
  });
});

describe("passkey purposes", () => {
  async function startLeavesAttempts(fields: Record<string, string>) {
    const before = await countRows("sign_in_attempts");
    const response = await provider().start(startRequest(fields));
    await expectFailure(response, 400, "unsupported_purpose");
    expect(await countRows("sign_in_attempts")).toBe(before);
  }

  async function finishLeavesTries(body: string) {
    const attempt = await startedSignUp();
    const result = await provider().finish(
      finishRequest(body, { cookie: attempt.cookie }),
    );
    await expectFailure(failureOf(result), 400, "unsupported_purpose");
    expect((await attemptRow(attempt.attemptId)).finish_tries).toBe(0);
  }

  it("start with purpose sign-in is 200 with options and creates one sign-in attempt", async () => {
    const before = await countRows("sign_in_attempts");
    const response = await provider().start(
      startRequest({ ...signUpFields, purpose: "sign-in" }),
    );
    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    const challenge = isRecord(body) ? challengeOf(body.options) : "";
    expect(challenge).not.toBe("");
    const cookie = (response.headers.get("Set-Cookie") ?? "").split(";")[0];
    expect(cookie?.startsWith(`${attemptCookieName}=`)).toBe(true);
    expect(await countRows("sign_in_attempts")).toBe(before + 1);
    const row = await attemptRow(cookie?.split("=")[1] ?? "");
    expect(row.purpose).toBe("sign-in");
    expect(row.challenge).toBe(challenge);
  });

  it("start with no purpose is 400 unsupported_purpose and creates no attempt", async () => {
    const { displayName, inviteCode: code, timeZone } = signUpFields;
    await startLeavesAttempts({ displayName, inviteCode: code, timeZone });
  });

  it("start with purpose other is 400 unsupported_purpose and creates no attempt", async () => {
    await startLeavesAttempts({ ...signUpFields, purpose: "other" });
  });

  it("finish with purpose sign-in and no attempt cookie is 400 attempt_missing and takes no attempt", async () => {
    const attempt = await startedSignUp();
    const result = await provider().finish(
      finishRequest({ ...defaultBody, purpose: "sign-in" }),
    );
    await expectFailure(failureOf(result), 400, "attempt_missing");
    expect((await attemptRow(attempt.attemptId)).finish_tries).toBe(0);
  });

  it("finish with a body that isn't JSON is 400 unsupported_purpose and takes no attempt", async () => {
    await finishLeavesTries("this is not json");
  });

  it("finish with no purpose is 400 unsupported_purpose and takes no attempt", async () => {
    await finishLeavesTries(JSON.stringify({ inviteCode, response: {} }));
  });
});

describe("passkey finish, sign-up", () => {
  it("a body without a response is verification_failed", async () => {
    const { cookie } = await startedSignUp();
    const result = await provider().finish(
      finishRequest({ purpose: "sign-up", inviteCode }, { cookie }),
    );
    await expectFailure(failureOf(result), 400, "verification_failed");
  });

  it("a wrong invite code is 422, creates nothing and takes no try", async () => {
    const { cookie, attemptId } = await startedSignUp();
    const users = await countRows("users");
    const identities = await countRows("identities");
    const result = await provider().finish(
      finishRequest({ ...defaultBody, inviteCode: "wrong" }, { cookie }),
    );
    const response = failureOf(result);
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toEqual({
      fieldErrors: { inviteCode: inviteCodeErrorMessage },
      values: {},
    });
    expect(await countRows("users")).toBe(users);
    expect(await countRows("identities")).toBe(identities);
    expect((await attemptRow(attemptId)).finish_tries).toBe(0);
  });

  it("finish with a numeric inviteCode is 422 with the invite error, not 500", async () => {
    const { cookie } = await startedSignUp();
    const result = await provider().finish(
      finishRequest(
        { purpose: "sign-up", inviteCode: 12345, response: {} },
        { cookie },
      ),
    );
    const response = failureOf(result);
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toMatchObject({
      fieldErrors: { inviteCode: inviteCodeErrorMessage },
    });
  });

  it("without an attempt cookie is attempt_missing", async () => {
    const result = await provider().finish(finishRequest(defaultBody));
    await expectFailure(failureOf(result), 400, "attempt_missing");
  });

  it("an expired attempt is attempt_expired", async () => {
    const { cookie, attemptId } = await startedSignUp();
    await setAttemptColumn(attemptId, "expires_at", Date.now() - 1);
    const result = await provider().finish(
      finishRequest(defaultBody, { cookie }),
    );
    await expectFailure(failureOf(result), 400, "attempt_expired");
  });

  it("a sign-in attempt is attempt_missing for a sign-up finish", async () => {
    const { attemptId } = await directory().createAttempt({
      provider: "passkey",
      purpose: "sign-in",
      challenge: "challenge",
      details: {},
    });
    const cookie = `${attemptCookieName}=${attemptId}`;
    const result = await provider().finish(
      finishRequest(defaultBody, { cookie }),
    );
    await expectFailure(failureOf(result), 400, "attempt_missing");
  });

  it("two overlapping finishes on one attempt: one identity, one attempt_missing", async () => {
    const { cookie, options } = await startedSignUp();
    const response = await buildRegistrationResponse({
      challenge: challengeOf(options),
      origin,
      rpId: "example.com",
    });
    const body = { purpose: "sign-up", inviteCode, response };
    const results = await Promise.all([
      provider().finish(finishRequest(body, { cookie })),
      provider().finish(finishRequest(body, { cookie })),
    ]);
    const refused = results.filter(
      (result): result is Response => result instanceof Response,
    );
    expect(results).toHaveLength(2);
    expect(refused).toHaveLength(1);
    for (const loser of refused) {
      await expectFailure(loser, 400, "attempt_missing");
    }
  });

  it("allows five tries, then answers 429 with Retry-After", async () => {
    const { cookie, attemptId } = await startedSignUp();
    await setAttemptColumn(attemptId, "finish_tries", 3);
    const finish = async () =>
      failureOf(
        await provider().finish(
          finishRequest({ ...defaultBody, response: "garbage" }, { cookie }),
        ),
      );
    await expectFailure(await finish(), 400, "verification_failed");
    await expectFailure(await finish(), 400, "verification_failed");
    const limited = await finish();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(await bodyOf(limited)).toMatchObject({
      error: "rate_limited",
      retryAfterSeconds: 60,
    });
  });
});

describe("a whole sign-up through the Worker", () => {
  function post(path: string, headers: Record<string, string>, body: BodyInit) {
    return exports.default.fetch(`${origin}${path}`, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: origin, Accept: "application/json", ...headers },
      body,
    });
  }

  function sessionOf(response: Response) {
    const cookie = (response.headers.getSetCookie()[0] ?? "").split(";")[0];
    return parseSessionCookie(
      new Request(origin, { headers: { Cookie: cookie ?? "" } }),
    );
  }

  async function startThroughWorker(clientAddress: string) {
    const started = await post(
      "/auth/passkey/start",
      { "cf-connecting-ip": clientAddress },
      new URLSearchParams(signUpFields),
    );
    expect(started.status).toBe(200);
    const body = await bodyOf(started);
    const cookie = (started.headers.get("Set-Cookie") ?? "").split(";")[0];
    return {
      cookie: cookie ?? "",
      challenge: challengeOf(isRecord(body) ? body.options : undefined),
    };
  }

  async function signUpWith(aaguid: string) {
    const clientAddress = address();
    const { cookie, challenge } = await startThroughWorker(clientAddress);
    const registration = await buildRegistrationResponse({
      challenge,
      origin,
      rpId: "example.com",
      aaguid,
    });
    const finished = await post(
      "/auth/passkey/finish",
      {
        "Content-Type": "application/json",
        "cf-connecting-ip": clientAddress,
        Cookie: cookie,
      },
      JSON.stringify({
        purpose: "sign-up",
        inviteCode,
        response: registration,
      }),
    );
    expect(finished.status).toBe(200);
    const userId = sessionOf(finished)?.userId ?? "";
    return { passkeys: await passkeysOf(userId) };
  }

  it("names the passkey after its authenticator and stores the AAGUID", async () => {
    const googleAaguid = "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4";
    const { passkeys } = await signUpWith(googleAaguid);
    expect(passkeys).toHaveLength(1);
    expect(passkeys[0]).toMatchObject({
      name: "Google Password Manager",
      aaguid: googleAaguid,
    });
  });

  it("creates the person, their passkey and a session, and a replay is refused", async () => {
    const clientAddress = address();
    const { cookie, challenge } = await startThroughWorker(clientAddress);
    const registration = await buildRegistrationResponse({
      challenge,
      origin,
      rpId: "example.com",
    });
    const finishHeaders = {
      "Content-Type": "application/json",
      "cf-connecting-ip": clientAddress,
      Cookie: cookie,
    };
    const finishBody = JSON.stringify({
      purpose: "sign-up",
      inviteCode,
      response: registration,
    });

    const finished = await post(
      "/auth/passkey/finish",
      finishHeaders,
      finishBody,
    );
    expect(finished.status).toBe(200);
    expect(await bodyOf(finished)).toEqual({ redirectTo: "/inbox" });
    const session = sessionOf(finished);
    const userId = session?.userId ?? "";
    const store = environment.OWNER_STORE.getByName(userId);
    expect(
      await store.verifySession(
        session?.sessionId ?? "",
        session?.secret ?? "",
      ),
    ).toBe(true);
    expect(await store.getProfile()).toEqual({
      userId,
      displayName: "Alex",
      timeZone: "Europe/Paris",
    });
    const passkeys = await passkeysOf(userId);
    expect(passkeys).toHaveLength(1);
    expect(passkeys[0]).toMatchObject({
      credential_id: registration.id,
      aaguid: "00000000-0000-0000-0000-000000000000",
      name: "Passkey",
      transports: JSON.stringify(["internal"]),
    });
    expect(passkeys[0]?.last_used_at).not.toBeNull();
    expect(await store.getVersion()).toBe(2);
    expect(await directory().findUser("passkey", registration.id)).toBe(userId);

    const replay = await post(
      "/auth/passkey/finish",
      finishHeaders,
      finishBody,
    );
    await expectFailure(replay, 400, "attempt_missing");
  });
});
