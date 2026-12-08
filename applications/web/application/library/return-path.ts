const fallback = "/inbox";

export function safeReturnPath(
  value: string | null,
  requestUrl: string | URL,
): string {
  if (value === null || !value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  const origin = new URL(requestUrl).origin;
  return new URL(value, requestUrl).origin === origin ? value : fallback;
}
