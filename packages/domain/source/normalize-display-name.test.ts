import { describe, expect, it } from "vitest";
import { normalizeDisplayName } from "./normalize-display-name.ts";

const empty = { ok: false, error: "empty", length: 0 };

// Fixtures are built from code points so they survive copy and paste.
const text = (...codePoints: number[]) => String.fromCodePoint(...codePoints);
const lineSeparator = text(0x2028);
const paragraphSeparator = text(0x2029);
const invisible = text(0x200b, 0x200c, 0xfeff, 0x2060);
const womanTechnologist = text(0x1f469, 0x200d, 0x1f4bb);

describe("normalizeDisplayName", () => {
  it("normalizes to NFC and trims", () => {
    expect(normalizeDisplayName(text(0x65, 0x301))).toEqual({
      ok: true,
      displayName: text(0xe9),
    });
    expect(normalizeDisplayName("  a  ")).toEqual({
      ok: true,
      displayName: "a",
    });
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
    expect(normalizeDisplayName(input)).toEqual({
      ok: true,
      displayName: "a b",
    });
  });

  it("keeps spaces that don't touch a line break", () => {
    expect(normalizeDisplayName("a  b")).toEqual({
      ok: true,
      displayName: "a  b",
    });
  });

  it.each([invisible, "\t\0", "", "   ", null, undefined, 42, {}])(
    "rejects %j as empty",
    (input) => {
      expect(normalizeDisplayName(input)).toEqual(empty);
    },
  );

  it("keeps invisible characters and joiner sequences", () => {
    const input = `a${text(0x200b)}b`;
    expect(normalizeDisplayName(input)).toEqual({
      ok: true,
      displayName: input,
    });
    expect(normalizeDisplayName(womanTechnologist)).toEqual({
      ok: true,
      displayName: womanTechnologist,
    });
  });

  it.each(["x", text(0x1f600)])("caps %j at 80 graphemes", (unit) => {
    expect(normalizeDisplayName(unit.repeat(80)).ok).toBe(true);
    expect(normalizeDisplayName(unit.repeat(81))).toEqual({
      ok: false,
      error: "too-long",
      length: 81,
    });
  });
});
