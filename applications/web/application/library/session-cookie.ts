// The cookie's shape is documentation/decisions/0027-hand-written-sessions.md.
export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const localHosts = new Set(["localhost", "127.0.0.1"]);

type SessionCookieValue = { userId: string; sessionId: string; secret: string };

function isLocal(requestUrl: string | URL): boolean {
  const url = new URL(requestUrl);
  return url.protocol === "http:" && localHosts.has(url.hostname);
}

export function hostCookieName(base: string, requestUrl: string | URL): string {
  return isLocal(requestUrl) ? base : `__Host-${base}`;
}

export function sessionCookieName(requestUrl: string | URL): string {
  return hostCookieName("session", requestUrl);
}

function attributes(requestUrl: string | URL, maxAge: number): string {
  const secure = isLocal(requestUrl) ? "" : "; Secure";
  return `HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maxAge)}${secure}`;
}

export function serializeSessionCookie(
  session: SessionCookieValue & { expiresAt: number },
  requestUrl: string | URL,
): string {
  const seconds = Math.max(
    0,
    Math.ceil((session.expiresAt - Date.now()) / 1000),
  );
  const value = `${session.userId}.${session.sessionId}.${session.secret}`;
  return `${sessionCookieName(requestUrl)}=${value}; ${attributes(requestUrl, seconds)}`;
}

export function clearSessionCookie(requestUrl: string | URL): string {
  return `${sessionCookieName(requestUrl)}=; ${attributes(requestUrl, 0)}`;
}

// Development builds only: signing out sets it so adoption stops, and a sign-in clears it
// (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md). It is a session
// cookie, so it carries no Secure attribute: it only exists on the hosts that adopt the development
// user. The worktree readiness probe sends it by name (scripts/worktree-dev/readiness.ts).
export const adoptionPausedCookieName = "development-adoption-paused";

export function pauseAdoptionCookie(): string {
  return `${adoptionPausedCookieName}=1; HttpOnly; SameSite=Lax; Path=/`;
}

export function clearAdoptionPausedCookie(): string {
  return `${adoptionPausedCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function hasAdoptionPausedCookie(request: Request): boolean {
  return (request.headers.get("Cookie") ?? "")
    .split(";")
    .some((part) => part.trim().startsWith(`${adoptionPausedCookieName}=`));
}

/** The raw value of the session cookie for this request's environment, or `null` when there is none. */
function readSessionCookie(request: Request): string | null {
  const name = sessionCookieName(request.url);
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator !== -1 && trimmed.slice(0, separator) === name) {
      return trimmed.slice(separator + 1);
    }
  }
  return null;
}

export function hasSessionCookie(request: Request): boolean {
  return readSessionCookie(request) !== null;
}

export function parseSessionCookie(
  request: Request,
): SessionCookieValue | null {
  const value = readSessionCookie(request);
  if (value === null) return null;
  const parts = value.split(".");
  const [userId, sessionId, secret] = parts;
  if (parts.length !== 3 || !userId || !sessionId || !secret) return null;
  if (!uuidPattern.test(userId) || !uuidPattern.test(sessionId)) return null;
  return secretPattern.test(secret) ? { userId, sessionId, secret } : null;
}
