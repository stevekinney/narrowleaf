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

/**
 * The hash the store keeps, or `null` for a secret that isn't one. With a verified session the
 * session id goes into the hash, so a pending consent made in one session can't be answered from
 * another session of the same person. Without one (the development user adopted without a session)
 * the cookie secret alone binds it. Neither the secret nor the session id is stored.
 */
export async function hashBindingSecret(
  secret: string,
  sessionId: string | null,
): Promise<string | null> {
  const bytes = decodeSecret(secret);
  if (bytes === null) return null;
  if (sessionId === null) return await hashSecret(bytes);
  // The secret is always 32 bytes, so the session id after it can't shift into it.
  const session = new TextEncoder().encode(`session:${sessionId}`);
  const joined = new Uint8Array(bytes.length + session.length);
  joined.set(bytes);
  joined.set(session, bytes.length);
  return await hashSecret(joined);
}

/** `Path=/` because the `__Host-` prefix requires it; the cookie only ever proves which browser it is. */
export function serializeBindingCookie(
  secret: string,
  requestUrl: string,
): string {
  const secure = new URL(requestUrl).protocol === "https:" ? "; Secure" : "";
  return `${cookieName(requestUrl)}=${secret}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maximumAgeSeconds)}${secure}`;
}
