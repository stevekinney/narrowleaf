import { describe, expect, it } from "vitest";
import { passkeyName } from "./passkey-name.ts";

describe("passkeyName", () => {
  it("names a known authenticator, in either case", () => {
    expect(passkeyName("fbfc3007-154e-4ecc-8c0b-6e020557d7bd")).toBe(
      "Apple Passwords",
    );
    expect(passkeyName("FBFC3007-154E-4ECC-8C0B-6E020557D7BD")).toBe(
      "Apple Passwords",
    );
    expect(passkeyName("ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4")).toBe(
      "Google Password Manager",
    );
  });

  it("falls back to Passkey for the all-zero, an unknown and an empty AAGUID", () => {
    expect(passkeyName("00000000-0000-0000-0000-000000000000")).toBe("Passkey");
    expect(passkeyName("11111111-2222-3333-4444-555555555555")).toBe("Passkey");
    expect(passkeyName("")).toBe("Passkey");
  });

  it("doesn't treat an inherited property as a name", () => {
    expect(passkeyName("constructor")).toBe("Passkey");
    expect(passkeyName("__proto__")).toBe("Passkey");
  });
});
