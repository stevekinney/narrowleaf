function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Turns the downloaded AAGUID list into a map from lowercase AAGUID to authenticator name. Entries
 * without a non-empty string `name` are skipped; the icons are dropped. It does no I/O.
 */
export function buildPasskeyNames(source: unknown): Record<string, string> {
  if (!isRecord(source)) return {};
  const names: Record<string, string> = {};
  for (const [aaguid, entry] of Object.entries(source)) {
    if (!isRecord(entry)) continue;
    const { name } = entry;
    if (typeof name === "string" && name !== "") {
      names[aaguid.toLowerCase()] = name;
    }
  }
  // The default code-unit order, which is what `.sort()` gives.
  return Object.fromEntries(Object.entries(names).sort());
}
