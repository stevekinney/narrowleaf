import { describe, expect, it, vi } from "vitest";
import {
  inviteCodeVariable,
  readProductionArguments,
  redact,
} from "./verify-production.ts";

const secret = "a-made-up-code-for-tests";
const environment = { [inviteCodeVariable]: secret };

describe("readProductionArguments", () => {
  it("returns the URL without trailing slashes and the code from the environment", () => {
    expect(
      readProductionArguments(["https://x.workers.dev/"], environment),
    ).toEqual({ baseUrl: "https://x.workers.dev", inviteCode: secret });
  });

  it("skips a literal -- and ignores --screenshots and --run with their values", () => {
    expect(
      readProductionArguments(
        [
          "--",
          "--screenshots",
          "/somewhere/else",
          "--run",
          "2",
          "https://x.workers.dev",
        ],
        environment,
      ),
    ).toEqual({ baseUrl: "https://x.workers.dev", inviteCode: secret });
  });

  it("finds the URL after the options too", () => {
    expect(
      readProductionArguments(
        ["--run", "3", "https://x.workers.dev", "--screenshots", "/tmp/x"],
        environment,
      ).baseUrl,
    ).toBe("https://x.workers.dev");
  });

  it("throws on a URL that isn't https, and on no URL", () => {
    expect(() =>
      readProductionArguments(["http://x.workers.dev"], environment),
    ).toThrow("Usage:");
    expect(() => readProductionArguments(["--run", "2"], environment)).toThrow(
      "Usage:",
    );
  });

  it("throws when the code is unset or empty", () => {
    expect(() =>
      readProductionArguments(["https://x.workers.dev"], {}),
    ).toThrow(inviteCodeVariable);
    expect(() =>
      readProductionArguments(["https://x.workers.dev"], {
        [inviteCodeVariable]: "",
      }),
    ).toThrow(inviteCodeVariable);
  });

  it("never puts the code in the message for a bad URL", () => {
    expect.assertions(1);
    try {
      readProductionArguments(["http://x.workers.dev"], environment);
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});

describe("redact", () => {
  it("replaces every occurrence", () => {
    expect(redact("abc secret def secret", "secret")).toBe(
      "abc [invite code] def [invite code]",
    );
  });

  it("returns the text unchanged for an empty secret", () => {
    expect(redact("abc secret", "")).toBe("abc secret");
  });
});

describe("importing the module", () => {
  it("doesn't launch a browser or exit", async () => {
    const exitSpy = vi.spyOn(process, "exit");
    vi.resetModules();
    try {
      await import("./verify-production.ts");
      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});
