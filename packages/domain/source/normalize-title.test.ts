import { describe, expect, it } from "vitest";
import { graphemeLength, normalizeTitle } from "./normalize-title.ts";

const empty = { ok: false, error: "empty", length: 0 };

// Fixtures are built from code points so they survive copy and paste.
const text = (...codePoints: number[]) => String.fromCodePoint(...codePoints);
const lineSeparator = text(0x2028);
const paragraphSeparator = text(0x2029);
const invisible = text(0x200b, 0x200c, 0xfeff, 0x2060);
const womanTechnologist = text(0x1f469, 0x200d, 0x1f4bb);

describe("normalizeTitle", () => {
  it("normalizes to NFC and trims", () => {
    expect(normalizeTitle(text(0x65, 0x301))).toEqual({
      ok: true,
      title: text(0xe9),
    });
    expect(normalizeTitle("  a  ")).toEqual({ ok: true, title: "a" });
  });

  it.each([
    "a\nb",
    "a\r\nb",
    "a\rb",
    `a${lineSeparator}b`,
    `a${paragraphSeparator}b`,
    "a\n\nb",
    "a \n b",
  ])("turns the line break in %j into one space", (input) => {
    expect(normalizeTitle(input)).toEqual({ ok: true, title: "a b" });
  });

  it("keeps spaces that don't touch a line break", () => {
    expect(normalizeTitle("a  b")).toEqual({ ok: true, title: "a  b" });
  });

  it.each([invisible, "\t\0", "", "   ", null, undefined, 42, {}])(
    "rejects %j as empty",
    (input) => {
      expect(normalizeTitle(input)).toEqual(empty);
    },
  );

  it("keeps invisible characters inside the text", () => {
    const input = `a${text(0x200b)}b`;
    expect(normalizeTitle(input)).toEqual({ ok: true, title: input });
  });

  it("keeps a zero-width joiner sequence intact", () => {
    expect(normalizeTitle(womanTechnologist)).toEqual({
      ok: true,
      title: womanTechnologist,
    });
    expect(Array.from(womanTechnologist)).toHaveLength(3);
    expect(graphemeLength(womanTechnologist)).toBe(1);
  });

  it.each(["x", text(0x1f600)])("caps %j at 500 graphemes", (unit) => {
    expect(normalizeTitle(unit.repeat(500)).ok).toBe(true);
    expect(normalizeTitle(unit.repeat(501))).toEqual({
      ok: false,
      error: "too-long",
      length: 501,
    });
  });
});
