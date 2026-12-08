import { normalizeText } from "./normalize-title.ts";

export type NormalizedDisplayName =
  | { ok: true; displayName: string }
  | { ok: false; error: "empty" | "too-long"; length: number };

export function normalizeDisplayName(raw: unknown): NormalizedDisplayName {
  const result = normalizeText(raw, 80);
  return result.ok ? { ok: true, displayName: result.text } : result;
}
