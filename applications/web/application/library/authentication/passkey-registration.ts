import type { NewPasskey } from "@narrowleaf/storage/owner-store";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { relyingPartyFor } from "./relying-party.ts";

// The library and its X.509 and CBOR dependencies take about a second to load. A Worker's startup
// can't afford that, and a request that never signs up shouldn't pay it, so they load on first use.
async function webauthn() {
  return await import("@simplewebauthn/server");
}

// ES256 and RS256, offered and accepted alike.
const supportedAlgorithmIDs = [-7, -257];

export type RegistrationInfo = {
  aaguid: string;
  credential: {
    id: string;
    publicKey: Uint8Array;
    counter: number;
    transports?: string[];
  };
};

/** Shared by sign-up and Profile's add-a-passkey. */
export async function registrationOptionsFor(input: {
  request: Request;
  userId: string;
  displayName: string;
  excludeCredentials?: { id: string; transports?: string[] }[];
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { request, userId, displayName, excludeCredentials } = input;
  const { generateRegistrationOptions } = await webauthn();
  return await generateRegistrationOptions({
    rpName: "Narrowleaf",
    rpID: relyingPartyFor(request.url).id,
    userName: displayName,
    userDisplayName: displayName,
    userID: new TextEncoder().encode(userId),
    attestationType: "none",
    // Built fresh on every call: the library writes `requireResidentKey` into it.
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "preferred",
    },
    supportedAlgorithmIDs,
    excludeCredentials: excludeCredentials ?? [],
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRegistrationResponse(
  value: unknown,
): value is RegistrationResponseJSON {
  if (!isRecord(value) || !isRecord(value.response)) return false;
  const { id, rawId, type, clientExtensionResults } = value;
  const { clientDataJSON, attestationObject } = value.response;
  return (
    typeof id === "string" &&
    typeof rawId === "string" &&
    typeof type === "string" &&
    isRecord(clientExtensionResults) &&
    typeof clientDataJSON === "string" &&
    typeof attestationObject === "string"
  );
}

/** The verified credential, or `null` when the response is malformed, fails verification or throws. */
export async function verifyRegistration(input: {
  request: Request;
  response: unknown;
  expectedChallenge: string;
}): Promise<RegistrationInfo | null> {
  const { request, response, expectedChallenge } = input;
  if (!isRegistrationResponse(response)) return null;
  const { id, origin } = relyingPartyFor(request.url);
  try {
    const { verifyRegistrationResponse } = await webauthn();
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: id,
      requireUserVerification: false,
      supportedAlgorithmIDs,
    });
    if (!result.verified) return null;
    const { aaguid, credential } = result.registrationInfo;
    return { aaguid, credential };
  } catch {
    return null;
  }
}

export function toNewPasskey(input: {
  registrationInfo: RegistrationInfo;
  name: string;
  lastUsedAt: number | null;
}): NewPasskey {
  const { registrationInfo, name, lastUsedAt } = input;
  const { credential } = registrationInfo;
  return {
    credentialId: credential.id,
    publicKey: credential.publicKey,
    counter: credential.counter,
    transports: credential.transports ?? [],
    aaguid: registrationInfo.aaguid,
    name,
    lastUsedAt,
  };
}
