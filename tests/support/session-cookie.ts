// On loopback over HTTP the application names its session cookie `session`; on any other origin,
// such as a branch-named HTTPS address, it is `__Host-session` and Secure
// (applications/web/application/library/session-cookie.ts).
const sessionCookieNames = new Set(["session", "__Host-session"]);

export function isSessionCookie(cookie: { name: string }): boolean {
  return sessionCookieNames.has(cookie.name);
}
