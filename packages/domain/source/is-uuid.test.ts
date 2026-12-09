import { describe, expect, it } from "vitest";
import { isUuid } from "./is-uuid.ts";

describe("isUuid", () => {
  it("accepts what crypto.randomUUID makes", () => {
    expect(isUuid(crypto.randomUUID())).toBe(true);
  });

  it("rejects anything else", () => {
    const lowercase = crypto.randomUUID();
    expect(isUuid(lowercase.toUpperCase())).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid(`${lowercase} `)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});
