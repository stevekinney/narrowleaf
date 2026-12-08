/** `8f3a91c24be7aa01-IAD` becomes `req 8f3a-91c2-4be7`; no hexadecimal characters gives `null`. */
export function shortRequestId(requestId: string): string | null {
  const digits = requestId.replaceAll(/[^0-9a-f]/g, "").slice(0, 12);
  if (digits.length === 0) return null;
  const groups = digits.match(/.{1,4}/g) ?? [];
  return `req ${groups.join("-")}`;
}
