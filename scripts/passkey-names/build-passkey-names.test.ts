import { describe, expect, it } from "vitest";
import { buildPasskeyNames } from "./build-passkey-names.ts";

describe("buildPasskeyNames", () => {
  it("keeps named entries, lowercases keys, drops icons and sorts", () => {
    const result = buildPasskeyNames({
      B: { name: "Beta", icon_dark: "x" },
      a: { name: "Alpha" },
      c: { name: "" },
      d: {},
      ["e"]: "text",
      f: { name: 3 },
    });
    expect(result).toEqual({ a: "Alpha", b: "Beta" });
    expect(Object.keys(result)).toEqual(["a", "b"]);
  });

  it("gives an empty object for null, an array and a string", () => {
    expect(buildPasskeyNames(null)).toEqual({});
    expect(buildPasskeyNames([{ name: "Alpha" }])).toEqual({});
    expect(buildPasskeyNames("text")).toEqual({});
  });
});
