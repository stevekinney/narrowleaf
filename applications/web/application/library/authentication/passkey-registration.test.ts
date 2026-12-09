import { describe, expect, it } from "vitest";
import { buildRegistrationResponse } from "../../../test-support/registration-response.ts";
import { toNewPasskey, verifyRegistration } from "./passkey-registration.ts";

const request = new Request("http://example.com/auth/passkey/finish", {
  method: "POST",
});
const origin = "http://example.com";
const rpId = "example.com";
const zeroAaguid = "00000000-0000-0000-0000-000000000000";

describe("toNewPasskey", () => {
  const publicKey = new Uint8Array([1, 2]);
  const registrationInfo = {
    credential: { id: "abc", publicKey, counter: 3, transports: ["internal"] },
    aaguid: zeroAaguid,
  };

  it("maps the registration info and passes the name and last use through", () => {
    expect(
      toNewPasskey({ registrationInfo, name: "Laptop", lastUsedAt: 5 }),
    ).toEqual({
      credentialId: "abc",
      publicKey,
      counter: 3,
      transports: ["internal"],
      aaguid: zeroAaguid,
      name: "Laptop",
      lastUsedAt: 5,
    });
    expect(
      toNewPasskey({ registrationInfo, name: "Passkey", lastUsedAt: null }),
    ).toMatchObject({ name: "Passkey", lastUsedAt: null });
  });

  it("gives no transports as an empty list", () => {
    const { id, publicKey: key, counter } = registrationInfo.credential;
    const bare = {
      credential: { id, publicKey: key, counter },
      aaguid: zeroAaguid,
    };
    expect(
      toNewPasskey({ registrationInfo: bare, name: "x", lastUsedAt: null })
        .transports,
    ).toEqual([]);
  });
});

describe("verifyRegistration", () => {
  it("accepts a response built for this challenge and origin", async () => {
    const response = await buildRegistrationResponse({
      challenge: "challenge-1",
      origin,
      rpId,
    });
    const verified = await verifyRegistration({
      request,
      response,
      expectedChallenge: "challenge-1",
    });
    expect(verified?.credential.id).toBe(response.id);
    expect(verified?.aaguid).toBe(zeroAaguid);
  });

  it("carries the AAGUID the response was built with", async () => {
    const aaguid = "fbfc3007-154e-4ecc-8c0b-6e020557d7bd";
    const response = await buildRegistrationResponse({
      challenge: "challenge-1",
      origin,
      rpId,
      aaguid,
    });
    const verified = await verifyRegistration({
      request,
      response,
      expectedChallenge: "challenge-1",
    });
    expect(verified?.aaguid).toBe(aaguid);
  });

  it("returns null for garbage", async () => {
    for (const response of [{}, null, "text", 12, { id: "x", response: 1 }]) {
      expect(
        await verifyRegistration({
          request,
          response,
          expectedChallenge: "challenge-1",
        }),
      ).toBeNull();
    }
  });

  it("returns null when the challenge, the origin or the relying party differs", async () => {
    const build = (override: { origin?: string; rpId?: string }) =>
      buildRegistrationResponse({
        challenge: "challenge-1",
        origin,
        rpId,
        ...override,
      });
    const check = async (response: unknown, expectedChallenge: string) =>
      await verifyRegistration({ request, response, expectedChallenge });
    expect(await check(await build({}), "challenge-2")).toBeNull();
    expect(
      await check(
        await build({ origin: "http://evil.example" }),
        "challenge-1",
      ),
    ).toBeNull();
    expect(
      await check(await build({ rpId: "evil.example" }), "challenge-1"),
    ).toBeNull();
  });
});
