import { describe, expect, test } from "vitest";
import { isLocalDevelopmentHost } from "./local-host.ts";

describe("isLocalDevelopmentHost", () => {
  test.each([
    "localhost",
    "127.0.0.1",
    "steve-move-seed-fixtures.narrowleaf.localhost",
    "e2e.nl-58-clarify-to-focus.narrowleaf.localhost",
  ])("accepts %s", (hostname) => {
    expect(isLocalDevelopmentHost(hostname)).toBe(true);
  });

  test.each([
    "example.com",
    "attacker.localhost",
    "evil-narrowleaf.localhost",
    "narrowleaf.localhost",
    "narrowleaf.localhost.evil.com",
    "x.narrowleaf.localhost.evil.com",
    "narrowleaf-localhost",
    "",
  ])("refuses %s", (hostname) => {
    expect(isLocalDevelopmentHost(hostname)).toBe(false);
  });
});
