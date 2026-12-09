import { env as environment, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { attemptCookieName } from "../library/authentication/attempt-cookie.ts";
import {
  address,
  attemptRow,
  bodyOf,
  directory,
  isRecord,
  origin,
  setAttemptColumn,
} from "../../test-support/passkey-requests.ts";
import { buildRegistrationResponse } from "../../test-support/registration-response.ts";
import { createSignedInPerson } from "../../test-support/signed-in-person.ts";

type Person = Awaited<ReturnType<typeof createSignedInPerson>>;

function call(
  path: "start" | "finish",
  options: { cookie?: string; clientAddress?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {
    Origin: origin,
    Accept: "application/json",
    "cf-connecting-ip": options.clientAddress ?? address(),
  };
  if (options.cookie !== undefined) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  return exports.default.fetch(`${origin}/profile/passkeys/${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    ...(options.body === undefined
      ? {}
      : {
          body:
            typeof options.body === "string"
              ? options.body
              : JSON.stringify(options.body),
        }),
  });
}

function storeFor(ownerId: string) {
  return environment.OWNER_STORE.getByName(ownerId);
}

/** The session cookie and the attempt cookie the browser would send to `finish`. */
function withAttempt(person: Person, attemptId: string): string {
  return `${person.cookie}; ${attemptCookieName(`${origin}/`)}=${attemptId}`;
}

async function started(person: Person) {
  const response = await call("start", { cookie: person.cookie });
  expect(response.status).toBe(200);
  const attemptCookie = (response.headers.get("Set-Cookie") ?? "").split(
    ";",
  )[0];
  const body = await bodyOf(response);
  const options: unknown = isRecord(body) ? body.options : undefined;
  if (!isRecord(options) || typeof options.challenge !== "string") {
    throw new Error("start returned no options");
  }
  return {
    attemptId: attemptCookie?.split("=")[1] ?? "",
    cookie: `${person.cookie}; ${attemptCookie ?? ""}`,
    challenge: options.challenge,
    options,
  };
}

function registration(challenge: string) {
  return buildRegistrationResponse({
    challenge,
    origin,
    rpId: "example.com",
  });
}

async function codeOf(response: Response): Promise<unknown> {
  const body = await bodyOf(response);
  return isRecord(body) ? body.error : undefined;
}

async function credentialCount(ownerId: string): Promise<number> {
  return (await storeFor(ownerId).listPasskeys()).length;
}

test("signed out, start and finish answer 401 session-ended", async () => {
  for (const path of ["start", "finish"] as const) {
    const response = await call(path, {
      body: path === "finish" ? {} : undefined,
    });
    expect(response.status).toBe(401);
    expect(await bodyOf(response)).toEqual({ error: "session-ended" });
  }
});

test("start sets the attempt cookie and excludes the person's own passkeys", async () => {
  const person = await createSignedInPerson({ passkeys: 2 });
  const { attemptId, options } = await started(person);
  expect(options.excludeCredentials).toEqual(
    person.passkeyIds.map((id) => ({ id, type: "public-key" })),
  );
  const row = await attemptRow(attemptId);
  expect(row.purpose).toBe("add-passkey");
  expect(JSON.parse(row.details)).toEqual({ userId: person.ownerId });
  expect(row.challenge).toBe(options.challenge);
});

test("finish adds the passkey, links it, clears the cookie and spends the attempt", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const { cookie, challenge } = await started(person);
  const response = await registration(challenge);
  const finished = await call("finish", { cookie, body: { response } });
  expect(finished.status).toBe(200);
  expect(await bodyOf(finished)).toEqual({ ok: true });
  expect(finished.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);

  const stored = await storeFor(person.ownerId).getPasskey(response.id);
  expect(stored).toMatchObject({ name: "Passkey", lastUsedAt: null });
  expect(await credentialCount(person.ownerId)).toBe(2);
  expect(await directory().findUser("passkey", response.id)).toBe(
    person.ownerId,
  );

  const replay = await call("finish", { cookie, body: { response } });
  expect(replay.status).toBe(400);
  expect(await codeOf(replay)).toBe("attempt_missing");
  expect(await credentialCount(person.ownerId)).toBe(2);
});

test("finish refuses an add-passkey attempt that names another person, and adds nothing", async () => {
  const alex = await createSignedInPerson({ passkeys: 1 });
  const blair = await createSignedInPerson({ passkeys: 1 });
  const { attemptId } = await directory().createAttempt({
    provider: "passkey",
    purpose: "add-passkey",
    challenge: "blairs-challenge",
    details: { userId: blair.ownerId },
  });
  const response = await registration("blairs-challenge");
  const finished = await call("finish", {
    cookie: withAttempt(alex, attemptId),
    body: { response },
  });
  expect(finished.status).toBe(400);
  expect(await codeOf(finished)).toBe("attempt_missing");
  expect(await credentialCount(alex.ownerId)).toBe(1);
  expect(await credentialCount(blair.ownerId)).toBe(1);
  expect(await storeFor(alex.ownerId).getPasskey(response.id)).toBeNull();
  expect(await directory().findUser("passkey", response.id)).toBeNull();
});

test("finish refuses a sign-in attempt, and a request with no attempt cookie", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const { attemptId } = await directory().createAttempt({
    provider: "passkey",
    purpose: "sign-in",
    challenge: "sign-in-challenge",
    details: {},
  });
  const response = await registration("sign-in-challenge");
  const wrongPurpose = await call("finish", {
    cookie: withAttempt(person, attemptId),
    body: { response },
  });
  expect(wrongPurpose.status).toBe(400);
  expect(await codeOf(wrongPurpose)).toBe("attempt_missing");

  const noCookie = await call("finish", {
    cookie: person.cookie,
    body: { response },
  });
  expect(noCookie.status).toBe(400);
  expect(await codeOf(noCookie)).toBe("attempt_missing");
  expect(await credentialCount(person.ownerId)).toBe(1);
});

test("finish with a body that isn't JSON, has no response or fails verification is verification_failed", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  for (const body of ["not json", {}, { response: {} }]) {
    const { cookie } = await started(person);
    const finished = await call("finish", { cookie, body });
    expect(finished.status).toBe(400);
    expect(await codeOf(finished)).toBe("verification_failed");
  }
  const { cookie } = await started(person);
  const wrongChallenge = await registration("some-other-challenge");
  const finished = await call("finish", {
    cookie,
    body: { response: wrongChallenge },
  });
  expect(await codeOf(finished)).toBe("verification_failed");
  expect(await credentialCount(person.ownerId)).toBe(1);
});

test("finish with an expired attempt is attempt_expired", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const { attemptId, cookie, challenge } = await started(person);
  await setAttemptColumn(attemptId, "expires_at", Date.now() - 1000);
  const response = await registration(challenge);
  const finished = await call("finish", { cookie, body: { response } });
  expect(finished.status).toBe(400);
  expect(await codeOf(finished)).toBe("attempt_expired");
  expect(await credentialCount(person.ownerId)).toBe(1);
});

test("finish after too many tries on one attempt is a 429", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const { attemptId, cookie, challenge } = await started(person);
  await setAttemptColumn(attemptId, "finish_tries", 5);
  const response = await registration(challenge);
  const finished = await call("finish", { cookie, body: { response } });
  expect(finished.status).toBe(429);
  expect(await bodyOf(finished)).toEqual({
    error: "rate-limited",
    retryAfterSeconds: 60,
  });
});

test("finish for a credential the person already has is 409 and writes nothing", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const { cookie, challenge } = await started(person);
  const response = await registration(challenge);
  await storeFor(person.ownerId).addPasskey({
    credentialId: response.id,
    publicKey: new Uint8Array([9]),
    counter: 0,
    transports: [],
    aaguid: "00000000-0000-0000-0000-000000000000",
    name: "Existing",
    lastUsedAt: null,
  });
  const version = await storeFor(person.ownerId).getVersion();
  const finished = await call("finish", { cookie, body: { response } });
  expect(finished.status).toBe(409);
  expect(await bodyOf(finished)).toEqual({ error: "already_registered" });
  expect(await storeFor(person.ownerId).getVersion()).toBe(version);
  expect((await storeFor(person.ownerId).getPasskey(response.id))?.name).toBe(
    "Existing",
  );
});

test("finish for a credential someone else holds is 409 and takes the new row back out", async () => {
  const alex = await createSignedInPerson({ passkeys: 1 });
  const blair = await createSignedInPerson({ passkeys: 1 });
  const { cookie, challenge } = await started(alex);
  const response = await registration(challenge);
  await directory().linkIdentity("passkey", response.id, blair.ownerId);
  const finished = await call("finish", { cookie, body: { response } });
  expect(finished.status).toBe(409);
  expect(await bodyOf(finished)).toEqual({ error: "already_registered" });
  expect(await storeFor(alex.ownerId).getPasskey(response.id)).toBeNull();
  expect(await credentialCount(alex.ownerId)).toBe(1);
  expect(await directory().findUser("passkey", response.id)).toBe(
    blair.ownerId,
  );
});

test("the eleventh start from one address in a minute is a 429 with Retry-After", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const clientAddress = address();
  const statuses: number[] = [];
  let last: Response | undefined;
  for (let index = 0; index < 11; index += 1) {
    last = await call("start", { cookie: person.cookie, clientAddress });
    statuses.push(last.status);
  }
  expect(statuses.slice(0, 10)).toEqual(Array<number>(10).fill(200));
  expect(last?.status).toBe(429);
  expect(last?.headers.get("Retry-After")).toBe("60");
  expect(await bodyOf(last ?? new Response())).toEqual({
    error: "rate-limited",
    retryAfterSeconds: 60,
  });
});

test("the eleventh finish from one address in a minute is a 429 with Retry-After", async () => {
  const person = await createSignedInPerson({ passkeys: 1 });
  const clientAddress = address();
  let last: Response | undefined;
  for (let index = 0; index < 11; index += 1) {
    last = await call("finish", {
      cookie: person.cookie,
      clientAddress,
      body: { response: {} },
    });
  }
  expect(last?.status).toBe(429);
  expect(last?.headers.get("Retry-After")).toBe("60");
  expect(await bodyOf(last ?? new Response())).toEqual({
    error: "rate-limited",
    retryAfterSeconds: 60,
  });
});
