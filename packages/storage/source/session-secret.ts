const secretPattern = /^[A-Za-z0-9_-]{43}$/;

export const secretByteLength = 32;

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Returns the 32 bytes behind a 43-character unpadded base64url secret, or `null` for anything else. */
export function decodeSecret(secret: string): Uint8Array<ArrayBuffer> | null {
  if (!secretPattern.test(secret)) return null;
  const binary = atob(secret.replaceAll("-", "+").replaceAll("_", "/") + "=");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  // 43 characters hold 258 bits: reject a final character whose spare bits aren't zero.
  return encodeBase64Url(bytes) === secret ? bytes : null;
}

// workerd's `timingSafeEqual` isn't in the DOM typings the web package compiles this file with.
type TimingSafeSubtle = SubtleCrypto & {
  timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean;
};

/** Compares two byte arrays of the same length without stopping at the first difference. */
export function constantTimeEqual(
  first: Uint8Array,
  second: Uint8Array,
): boolean {
  if (first.length !== second.length) return false;
  // The cast is needed because the DOM lib typings lack `timingSafeEqual`.
  return (crypto.subtle as TimingSafeSubtle).timingSafeEqual(first, second);
}

export function toHexadecimal(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function fromHexadecimal(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^(?:[0-9a-f]{2})+$/.test(text)) return null;
  const pairs = text.match(/../g) ?? [];
  return Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16));
}

export async function hashSecret(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return toHexadecimal(new Uint8Array(digest));
}
