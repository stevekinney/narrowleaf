import {
  decodeSecret,
  encodeBase64Url,
  hashSecret,
  secretByteLength,
} from "@narrowleaf/storage/session-secret";
import { hostCookieName } from "../session-cookie.ts";

// A pending consent is bound to the browser that was sent to `/authorize`: a random secret in a
// cookie, whose SHA-256 the person's store keeps beside the consent. The form must come back from
// the same browser, so a copied reference is worth nothing on its own.
const cookieBase = "mcp-consent";
const maximumAgeSeconds = 900;

function cookieName(requestUrl: string): string {
  return hostCookieName(cookieBase, requestUrl);
}

export function readBindingSecret(request: Request): string | null {
  const name = cookieName(request.url);
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator === -1 || trimmed.slice(0, separator) !== name) continue;
    const value = trimmed.slice(separator + 1);
    return decodeSecret(value) === null ? null : value;
  }
  return null;
}

export function newBindingSecret(): string {
  return encodeBase64Url(
    crypto.getRandomValues(new Uint8Array(secretByteLength)),
  );
}

/** The hash the store keeps, or `null` for a secret that isn't one. */
export async function hashBindingSecret(
  secret: string,
): Promise<string | null> {
  const bytes = decodeSecret(secret);
  return bytes === null ? null : await hashSecret(bytes);
}

/** `Path=/` because the `__Host-` prefix requires it; the cookie only ever proves which browser it is. */
export function serializeBindingCookie(
  secret: string,
  requestUrl: string,
): string {
  const secure = new URL(requestUrl).protocol === "https:" ? "; Secure" : "";
  return `${cookieName(requestUrl)}=${secret}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maximumAgeSeconds)}${secure}`;
}
