export type NewPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  name: string;
  lastUsedAt: number | null;
};

export type StoredPasskey = {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
};

export type PasskeyRow = {
  credential_id: string;
  public_key: ArrayBuffer;
  counter: number;
  transports: string;
  aaguid: string;
  name: string;
  created_at: number;
  last_used_at: number | null;
};

/** The stored column is a JSON array of strings; anything else reads as no transports. */
function parseTransports(text: string): string[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    const strings = parsed.filter(
      (entry): entry is string => typeof entry === "string",
    );
    return strings.length === parsed.length ? strings : [];
  } catch {
    return [];
  }
}

export function toStoredPasskey(row: PasskeyRow): StoredPasskey {
  return {
    credentialId: row.credential_id,
    publicKey: new Uint8Array(row.public_key),
    counter: row.counter,
    transports: parseTransports(row.transports),
    aaguid: row.aaguid,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}
