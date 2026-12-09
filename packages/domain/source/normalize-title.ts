// Text rules from documentation/decisions/0015-task-list-contract.md.
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

export type NormalizedText =
  | { ok: true; text: string }
  | { ok: false; error: "empty" | "too-long"; length: number };

export function graphemeLength(text: string): number {
  return Array.from(segmenter.segment(text)).length;
}

const lineBreakRuns = /\s*[\r\n\u{2028}\u{2029}]\s*/gu;
const invisibleCharacters = /[\u{200B}\u{200C}\u{FEFF}\u{2060}]|\p{Cc}/gu;

export function normalizeText(raw: unknown, maximum: number): NormalizedText {
  if (typeof raw !== "string") return { ok: false, error: "empty", length: 0 };
  const text = raw.normalize("NFC").replace(lineBreakRuns, " ").trim();
  if (text.replace(invisibleCharacters, "").trim() === "") {
    return { ok: false, error: "empty", length: 0 };
  }
  const length = graphemeLength(text);
  if (length > maximum) return { ok: false, error: "too-long", length };
  return { ok: true, text };
}

export type NormalizedTitle =
  | { ok: true; title: string }
  | { ok: false; error: "empty" | "too-long"; length: number };

export function normalizeTitle(raw: unknown): NormalizedTitle {
  const result = normalizeText(raw, 500);
  return result.ok ? { ok: true, title: result.text } : result;
}
