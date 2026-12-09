const loopbackHosts = new Set(["localhost", "127.0.0.1"]);

/** Every checkout's named address ends here (documentation/decisions/0041-name-local-addresses-from-the-branch.md). */
const namedHostSuffix = ".narrowleaf.localhost";

/**
 * Whether a request's host is one the development user may be adopted on: loopback, or a name under
 * `.narrowleaf.localhost` on a label boundary (documentation/decisions/0042-adopt-the-development-user-on-named-local-hosts.md).
 * `attacker.localhost` and `evil-narrowleaf.localhost` are not.
 */
export function isLocalDevelopmentHost(hostname: string): boolean {
  if (loopbackHosts.has(hostname)) return true;
  return (
    hostname.endsWith(namedHostSuffix) &&
    hostname.length > namedHostSuffix.length
  );
}
