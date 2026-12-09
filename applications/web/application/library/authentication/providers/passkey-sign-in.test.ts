import { runInDurableObject } from "cloudflare:test";
import { env as environment, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  address,
  bodyOf,
  directory,
  expectFailure,
  isRecord,
  origin,
} from "../../../../test-support/passkey-requests.ts";

function post(path: string, headers: Record<string, string>, body: BodyInit) {
  return exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: origin, Accept: "application/json", ...headers },
    body,
  });
}

function startRequest(clientAddress: string) {
  const form = new FormData();
  form.set("purpose", "sign-in");
  return post(
    "/auth/passkey/start",
    { "cf-connecting-ip": clientAddress },
    form,
  );
}

function finishRequest(
  clientAddress: string,
  cookie: string | undefined,
  body: unknown,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "cf-connecting-ip": clientAddress,
  };
  if (cookie !== undefined) headers.Cookie = cookie;
  return post("/auth/passkey/finish", headers, JSON.stringify(body));
}

/** A good sign-in `start`: the attempt cookie for the follow-up `finish`, and the options. */
async function startedSignIn(clientAddress: string) {
  const response = await startRequest(clientAddress);
  expect(response.status).toBe(200);
  const cookie = (response.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";
  const body = await bodyOf(response);
  const options = isRecord(body) ? body.options : undefined;
  if (!isRecord(options) || typeof options.challenge !== "string") {
    throw new Error("no options");
  }
  return {
    cookie,
    attemptId: cookie.split("=")[1] ?? "",
    options,
    challenge: options.challenge,
  };
}

function fakeAssertion(credentialId: string) {
  return {
    id: credentialId,
    rawId: credentialId,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: "bm90IGpzb24",
      authenticatorData: "AAAA",
      signature: "AAAA",
    },
  };
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function joined(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const whole = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return whole;
}

async function sha256(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

/** One DER integer: leading zeros dropped, and a `00` added back when the high bit is set. */
function derInteger(bytes: Uint8Array): Uint8Array {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  const trimmed = bytes.slice(start);
  const body =
    (trimmed[0] ?? 0) >= 0x80 ? joined(Uint8Array.of(0), trimmed) : trimmed;
  return joined(Uint8Array.of(0x02, body.length), body);
}

/** WebCrypto's 64-byte `r || s` as the DER `SEQUENCE` WebAuthn carries. */
function derSignature(signature: Uint8Array): Uint8Array {
  const body = joined(
    derInteger(signature.slice(0, 32)),
    derInteger(signature.slice(32)),
  );
  return joined(Uint8Array.of(0x30, body.length), body);
}

type SigningCredential = {
  credentialId: string;
  coseKey: Uint8Array;
  privateKey: CryptoKey;
};

/** An ES256 key pair, with the public half as the COSE key bytes the passkey table stores. */
async function newSigningCredential(): Promise<SigningCredential> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  if (jwk.x === undefined || jwk.y === undefined) throw new Error("no point");
  const coseKey = joined(
    Uint8Array.of(0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20),
    fromBase64Url(jwk.x),
    Uint8Array.of(0x22, 0x58, 0x20),
    fromBase64Url(jwk.y),
  );
  const credentialId = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  return { credentialId, coseKey, privateKey: pair.privateKey };
}

/** The response a device builds for `challenge`, signed the way WebAuthn says. */
async function signAssertion(
  credential: SigningCredential,
  challenge: string,
  counter: number,
) {
  const encoder = new TextEncoder();
  const clientData = encoder.encode(
    JSON.stringify({
      type: "webauthn.get",
      challenge,
      origin,
      crossOrigin: false,
    }),
  );
  const counterBytes = new Uint8Array(4);
  new DataView(counterBytes.buffer).setUint32(0, counter);
  const authenticatorData = joined(
    await sha256(encoder.encode("example.com")),
    Uint8Array.of(0x05),
    counterBytes,
  );
  const signed = joined(authenticatorData, await sha256(clientData));
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      credential.privateKey,
      signed,
    ),
  );
  return {
    id: credential.credentialId,
    rawId: credential.credentialId,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: toBase64Url(clientData),
      authenticatorData: toBase64Url(authenticatorData),
      signature: toBase64Url(derSignature(raw)),
    },
  };
}

function storeOf(userId: string) {
  return environment.OWNER_STORE.getByName(userId);
}

/** A person with one passkey, linked in the Directory the way sign-up leaves them. */
async function seedPerson(credential: SigningCredential) {
  const userId = crypto.randomUUID();
  await storeOf(userId).initializeOwner(
    { userId, displayName: "Alex", timeZone: "UTC" },
    {
      credentialId: credential.credentialId,
      publicKey: credential.coseKey,
      counter: 0,
      transports: [],
      aaguid: "00000000-0000-0000-0000-000000000000",
      name: "Passkey",
      lastUsedAt: null,
    },
  );
  await directory().linkIdentity("passkey", credential.credentialId, userId);
  return { userId, store: storeOf(userId) };
}

function sessionRows(userId: string): Promise<number> {
  return runInDurableObject(
    storeOf(userId),
    (_instance, state) =>
      state.storage.sql
        .exec<{ total: number }>("SELECT COUNT(*) AS total FROM sessions")
        .one().total,
  );
}

function signInAttempt(attemptId: string) {
  return runInDurableObject(directory(), (_instance, state) =>
    state.storage.sql
      .exec<{ purpose: string; challenge: string; details: string }>(
        "SELECT purpose, challenge, details FROM sign_in_attempts WHERE id = ?",
        attemptId,
      )
      .one(),
  );
}

describe("passkey start, sign-in", () => {
  it("answers options for any passkey and stores a sign-in attempt", async () => {
    const { options, attemptId, cookie, challenge } =
      await startedSignIn(address());
    expect(options.rpId).toBe("example.com");
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(cookie.startsWith("__Host-sign-in-attempt=")).toBe(true);
    const row = await signInAttempt(attemptId);
    expect(row.purpose).toBe("sign-in");
    expect(row.challenge).toBe(challenge);
    expect(JSON.parse(row.details)).toEqual({});
  });
});

describe("passkey finish, sign-in, before verification", () => {
  it("an id nobody has is unknown_credential", async () => {
    const clientAddress = address();
    const { cookie } = await startedSignIn(clientAddress);
    const response = await finishRequest(clientAddress, cookie, {
      purpose: "sign-in",
      response: fakeAssertion("made-up-id"),
    });
    await expectFailure(response, 400, "unknown_credential");
  });

  it("a sign-up attempt is attempt_missing", async () => {
    const clientAddress = address();
    const { attemptId } = await directory().createAttempt({
      provider: "passkey",
      purpose: "sign-up",
      challenge: "challenge",
      details: {},
    });
    const response = await finishRequest(
      clientAddress,
      `__Host-sign-in-attempt=${attemptId}`,
      { purpose: "sign-in", response: fakeAssertion("made-up-id") },
    );
    await expectFailure(response, 400, "attempt_missing");
  });

  it("a used attempt is attempt_missing", async () => {
    const clientAddress = address();
    const { cookie, attemptId } = await startedSignIn(clientAddress);
    expect(await directory().markAttemptUsed(attemptId)).toBe(true);
    const response = await finishRequest(clientAddress, cookie, {
      purpose: "sign-in",
      response: fakeAssertion("made-up-id"),
    });
    await expectFailure(response, 400, "attempt_missing");
  });

  it("no attempt cookie is attempt_missing", async () => {
    const response = await finishRequest(address(), undefined, {
      purpose: "sign-in",
      response: fakeAssertion("made-up-id"),
    });
    await expectFailure(response, 400, "attempt_missing");
  });

  it("a body with no response is verification_failed five times, then 429", async () => {
    const clientAddress = address();
    const { cookie } = await startedSignIn(clientAddress);
    for (let attempts = 0; attempts < 5; attempts += 1) {
      const response = await finishRequest(clientAddress, cookie, {
        purpose: "sign-in",
      });
      await expectFailure(response, 400, "verification_failed");
    }
    const limited = await finishRequest(clientAddress, cookie, {
      purpose: "sign-in",
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(await bodyOf(limited)).toMatchObject({
      error: "rate_limited",
      retryAfterSeconds: 60,
    });
  });
});

describe("passkey finish, sign-in, who the passkey belongs to", () => {
  it("garbage fields for a real passkey are verification_failed and open no session", async () => {
    const clientAddress = address();
    const alex = await seedPerson(await newSigningCredential());
    const blairCredential = await newSigningCredential();
    const blair = await seedPerson(blairCredential);
    const { cookie } = await startedSignIn(clientAddress);
    const response = await finishRequest(clientAddress, cookie, {
      purpose: "sign-in",
      response: fakeAssertion(blairCredential.credentialId),
    });
    await expectFailure(response, 400, "verification_failed");
    expect(await sessionRows(alex.userId)).toBe(0);
    expect(await sessionRows(blair.userId)).toBe(0);
  });

  it("a passkey with no profile is unknown_credential, like one nobody has", async () => {
    const clientAddress = address();
    const credentialId = toBase64Url(
      crypto.getRandomValues(new Uint8Array(16)),
    );
    const userId = crypto.randomUUID();
    await runInDurableObject(storeOf(userId), (_instance, state) => {
      state.storage.sql.exec(
        "INSERT INTO passkeys (credential_id, public_key, counter, transports, aaguid, name, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        credentialId,
        new Uint8Array([1, 2, 3]),
        0,
        "[]",
        "00000000-0000-0000-0000-000000000000",
        "Passkey",
        1,
        null,
      );
    });
    await directory().linkIdentity("passkey", credentialId, userId);
    const { cookie } = await startedSignIn(clientAddress);
    const response = await finishRequest(clientAddress, cookie, {
      purpose: "sign-in",
      response: fakeAssertion(credentialId),
    });
    await expectFailure(response, 400, "unknown_credential");
  });

  it("another person's object has no such passkey", async () => {
    const alex = await seedPerson(await newSigningCredential());
    const blairCredential = await newSigningCredential();
    await seedPerson(blairCredential);
    expect(
      await alex.store.getPasskey(blairCredential.credentialId),
    ).toBeNull();
  });
});

describe("passkey finish, sign-in, a real assertion", () => {
  it("signs in once, records the use, and refuses a replay and a repeated counter", async () => {
    const clientAddress = address();
    const credential = await newSigningCredential();
    const { userId, store } = await seedPerson(credential);
    const versionBefore = await store.getVersion();

    const first = await startedSignIn(clientAddress);
    const assertion = await signAssertion(credential, first.challenge, 1);
    const body = { purpose: "sign-in", response: assertion };
    const finished = await finishRequest(clientAddress, first.cookie, body);
    expect(finished.status).toBe(200);
    expect(await bodyOf(finished)).toEqual({ redirectTo: "/inbox" });
    expect(
      (finished.headers.getSetCookie()[0] ?? "").startsWith("__Host-session="),
    ).toBe(true);
    const stored = await store.getPasskey(credential.credentialId);
    expect(stored?.counter).toBe(1);
    expect(stored?.lastUsedAt).not.toBeNull();
    expect(await store.getVersion()).toBe(versionBefore + 2);
    expect(await sessionRows(userId)).toBe(1);

    const replay = await finishRequest(clientAddress, first.cookie, body);
    await expectFailure(replay, 400, "attempt_missing");

    const second = await startedSignIn(clientAddress);
    const repeated = await signAssertion(credential, second.challenge, 1);
    const refused = await finishRequest(clientAddress, second.cookie, {
      purpose: "sign-in",
      response: repeated,
    });
    await expectFailure(refused, 400, "verification_failed");
    expect((await store.getPasskey(credential.credentialId))?.counter).toBe(1);
  });
});
