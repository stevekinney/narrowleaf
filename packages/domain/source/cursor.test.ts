import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./cursor.ts";

const id = "0b1f6a52-3c1d-4e0a-9b43-5f3d8a1c2e77";

describe("encodeCursor and decodeCursor", () => {
  it("round-trips without padding or unsafe characters", () => {
    const encoded = encodeCursor({ timestamp: 1765000000000, id });
    expect(encoded).not.toMatch(/[=+/]/);
    expect(decodeCursor(encoded)).toEqual({ timestamp: 1765000000000, id });
  });

  it("returns an uppercase id as written", () => {
    const upper = id.toUpperCase();
    expect(decodeCursor(encodeCursor({ timestamp: 5, id: upper }))).toEqual({
      timestamp: 5,
      id: upper,
    });
  });

  it("round-trips a zero timestamp", () => {
    expect(decodeCursor(encodeCursor({ timestamp: 0, id }))).toEqual({
      timestamp: 0,
      id,
    });
  });

  const valid = encodeCursor({ timestamp: 1765000000000, id });
  const invalid: [string, unknown][] = [
    ["not base64url", "not-base64!"],
    ["empty", ""],
    ["one character", "A"],
    ["x:y", "eDp5"],
    ["percent signs", "%%%"],
    ["padded", `${valid}=`],
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["negative timestamp", encodeCursor({ timestamp: -1, id })],
    ["fractional timestamp", encodeCursor({ timestamp: 1.5, id })],
    ["unsafe timestamp", encodeCursor({ timestamp: 9007199254740992, id })],
    ["bad id", encodeCursor({ timestamp: 1, id: "not-a-uuid" })],
    ["extra colon", encodeCursor({ timestamp: 1, id: `${id}:extra` })],
    ["non-ASCII id", encodeCursor({ timestamp: 1, id: "\u{e9}" })],
  ];

  it.each(invalid)("returns null for %s without throwing", (_name, value) => {
    expect(() => decodeCursor(value)).not.toThrow();
    expect(decodeCursor(value)).toBeNull();
  });
});
