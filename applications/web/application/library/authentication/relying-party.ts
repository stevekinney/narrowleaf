/** The passkey relying party is the request's own host, so each environment keeps its own passkeys. */
export function relyingPartyFor(requestUrl: string): {
  id: string;
  origin: string;
} {
  const url = new URL(requestUrl);
  return { id: url.hostname, origin: url.origin };
}
