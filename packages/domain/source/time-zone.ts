// Any valid IANA time zone name, otherwise UTC (“0019 Each person has a time zone”).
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
