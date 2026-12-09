import { describe, expect, it, vi } from "vitest";
import {
  classifyAccount,
  inviteCodeVariable,
  readProductionArguments,
  redact,
  redactAndClip,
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

describe("redactAndClip", () => {
  const fake = "fake-secret-0123456789";

  /** Every run of four or more characters of the secret. */
  function fragments(text: string): string[] {
    const found: string[] = [];
    for (let start = 0; start + 4 <= text.length; start += 1) {
      for (let end = start + 4; end <= text.length; end += 1) {
        found.push(text.slice(start, end));
      }
    }
    return found;
  }

  it("leaves no fragment of the secret when it straddles the cut", () => {
    const limit = 50;
    for (
      let offset = limit - fake.length - 2;
      offset <= limit + 2;
      offset += 1
    ) {
      const text = `${"x".repeat(offset)}${fake}${"y".repeat(40)}`;
      const clipped = redactAndClip(text, fake, limit);
      expect(clipped.length).toBeLessThanOrEqual(limit);
      for (const fragment of fragments(fake)) {
        expect(clipped).not.toContain(fragment);
      }
    }
  });

  it("cuts to the limit when the secret isn't there", () => {
    expect(redactAndClip("abcdefghij", fake, 4)).toBe("abcd");
  });
});

describe("classifyAccount", () => {
  const answered = (status: number) => ({ status, cfRay: "ray" });

  it("counts a 200 as created", () => {
    expect(classifyAccount("inbox", answered(200))).toBe("created");
  });

  it("counts a server error as possibly created", () => {
    expect(classifyAccount("timeout", answered(500))).toBe("possibly created");
    expect(classifyAccount("timeout", answered(503))).toBe("possibly created");
  });

  it("counts a failed call or a timeout as possibly created", () => {
    expect(classifyAccount("timeout", null)).toBe("possibly created");
  });

  it("counts the invite-code error as not created", () => {
    expect(classifyAccount("invite error", null)).toBe("not created");
    expect(classifyAccount("invite error", answered(422))).toBe("not created");
  });

  it("counts the 400 and rate-limit answers as not created", () => {
    expect(classifyAccount("timeout", answered(400))).toBe("not created");
    expect(classifyAccount("timeout", answered(429))).toBe("not created");
  });

  it("treats an unexpected status as possibly created", () => {
    expect(classifyAccount("timeout", answered(404))).toBe("possibly created");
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
