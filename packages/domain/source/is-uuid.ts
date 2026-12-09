const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A lowercase UUID, which is what `crypto.randomUUID()` makes. */
export function isUuid(value: unknown): boolean {
  return typeof value === "string" && uuidPattern.test(value);
}
