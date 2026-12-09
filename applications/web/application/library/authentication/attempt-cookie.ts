import { hostCookieName, uuidPattern } from "../session-cookie.ts";

const lifetimeSeconds = 600;

export function attemptCookieName(requestUrl: string | URL): string {
  return hostCookieName("sign-in-attempt", requestUrl);
}

/** `Secure` goes with the `__Host-` form, which only exists off localhost. */
export function serializeAttemptCookie(
  attemptId: string,
  requestUrl: string | URL,
): string {
  const name = attemptCookieName(requestUrl);
  const secure = name.startsWith("__Host-") ? "; Secure" : "";
  return `${name}=${attemptId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(lifetimeSeconds)}${secure}`;
}

/** The attempt id from the request's cookie, or `null` when it is missing or isn't a UUID. */
export function parseAttemptCookie(request: Request): string | null {
  const name = attemptCookieName(request.url);
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator === -1 || trimmed.slice(0, separator) !== name) continue;
    const value = trimmed.slice(separator + 1);
    return uuidPattern.test(value) ? value : null;
  }
  return null;
}
