import passkeyNamesFile from "./passkey-names.json";

const passkeyNames: Readonly<Record<string, string>> = passkeyNamesFile;
const unknownAuthenticatorName = "Passkey";

/** The authenticator's name for an AAGUID, or `Passkey` when the list doesn't have it (including all zeros). */
export function passkeyName(aaguid: string): string {
  const key = aaguid.toLowerCase();
  return Object.hasOwn(passkeyNames, key)
    ? (passkeyNames[key] ?? unknownAuthenticatorName)
    : unknownAuthenticatorName;
}
