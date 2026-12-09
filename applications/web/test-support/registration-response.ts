type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

function head(majorType: number, length: number): number[] {
  const type = majorType << 5;
  if (length < 24) return [type | length];
  if (length < 256) return [type | 24, length];
  return [type | 25, length >> 8, length & 0xff];
}

function encodeCbor(value: CborValue): number[] {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    return [...head(3, bytes.length), ...bytes];
  }
  if (value instanceof Uint8Array) return [...head(2, value.length), ...value];
  const entries = [...value].flatMap(([key, entry]) => [
    ...encodeCbor(key),
    ...encodeCbor(entry),
  ]);
  return [...head(5, value.size), ...entries];
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function uuidBytes(uuid: string): Uint8Array {
  const pairs = uuid.replaceAll("-", "").match(/../g) ?? [];
  return Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16));
}

async function generatedPublicKey(): Promise<{ x: Uint8Array; y: Uint8Array }> {
  const { publicKey } = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  // The uncompressed point: 0x04, then x and y at 32 bytes each.
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
  return { x: point.slice(1, 33), y: point.slice(33, 65) };
}

function authenticatorData(input: {
  rpIdHash: Uint8Array;
  aaguid: Uint8Array;
  credentialId: Uint8Array;
  coseKey: Uint8Array;
}): Uint8Array {
  const { rpIdHash, aaguid, credentialId, coseKey } = input;
  const flags = 0x45; // user present, user verified, attested credential data
  const counter = [0, 0, 0, 0];
  const idLength = [credentialId.length >> 8, credentialId.length & 0xff];
  return Uint8Array.from([
    ...rpIdHash,
    flags,
    ...counter,
    ...aaguid,
    ...idLength,
    ...credentialId,
    ...coseKey,
  ]);
}

/**
 * The JSON a browser would post after `navigator.credentials.create`: a `none` attestation over a
 * fresh ES256 key, so the server's verification runs for real without a virtual authenticator.
 */
export async function buildRegistrationResponse(input: {
  challenge: string;
  origin: string;
  rpId: string;
  aaguid?: string;
}) {
  const { challenge, origin, rpId } = input;
  const aaguid = uuidBytes(
    input.aaguid ?? "00000000-0000-0000-0000-000000000000",
  );
  const { x, y } = await generatedPublicKey();
  const coseKey = Uint8Array.from(
    encodeCbor(
      new Map<number, CborValue>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, x],
        [-3, y],
      ]),
    ),
  );
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)),
  );
  const authData = authenticatorData({
    rpIdHash,
    aaguid,
    credentialId,
    coseKey,
  });
  const attestationObject = Uint8Array.from(
    encodeCbor(
      new Map<string, CborValue>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    ),
  );
  const clientData = new TextEncoder().encode(
    JSON.stringify({ type: "webauthn.create", challenge, origin }),
  );
  const id = base64Url(credentialId);
  return {
    id,
    rawId: id,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: base64Url(clientData),
      attestationObject: base64Url(attestationObject),
      transports: ["internal"],
    },
  };
}
