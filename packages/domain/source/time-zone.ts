// Any valid IANA time zone name, otherwise UTC (documentation/decisions/0019-each-person-has-a-time-zone.md).
export function normalizeTimeZone(value: unknown): string {
  if (typeof value !== "string" || value === "") return "UTC";
  if (value.startsWith("+") || value.startsWith("-")) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}
