import { describe, expect, it } from "vitest";
import { inviteCodeErrorMessage, inviteCodeMatches } from "./invite-code.ts";

const environment = { NARROWLEAF_INVITE_CODE: "narrowleaf-local" };

describe("inviteCodeMatches", () => {
  it("matches the secret after trimming", async () => {
    expect(await inviteCodeMatches(" narrowleaf-local ", environment)).toBe(
      true,
    );
    expect(await inviteCodeMatches("narrowleaf-local", environment)).toBe(true);
  });

  it("rejects a prefix, a longer code and a different case", async () => {
    expect(await inviteCodeMatches("narrowleaf-loca", environment)).toBe(false);
    expect(await inviteCodeMatches("narrowleaf-local2", environment)).toBe(
      false,
    );
    expect(await inviteCodeMatches("Narrowleaf-Local", environment)).toBe(
      false,
    );
  });

  it("matches nothing when the secret is unset, empty or not a string", async () => {
    for (const secret of [undefined, "", 12345, null]) {
      const unset = { NARROWLEAF_INVITE_CODE: secret };
      expect(await inviteCodeMatches("", unset)).toBe(false);
      expect(await inviteCodeMatches("narrowleaf-local", unset)).toBe(false);
    }
    expect(await inviteCodeMatches("", {})).toBe(false);
  });

  it("has the copy the contract names", () => {
    expect(inviteCodeErrorMessage).toBe(
      "That invite code isn't right. Check it and try again.",
    );
  });
});
