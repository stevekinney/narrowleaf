import { describe, expect, it } from "vitest";
import {
  inviteCodeProblem,
  setInviteCode,
  targetFor,
} from "./set-invite-code.ts";

const code = "correct-horse-battery-staple";

function dependencies(answers: string[], exitCode = 0) {
  const queue = [...answers];
  const stored: { target: string; code: string }[] = [];
  return {
    stored,
    readHidden: (): Promise<string> => Promise.resolve(queue.shift() ?? ""),
    putSecret: (target: { label: string }, value: string): Promise<number> => {
      stored.push({ target: target.label, code: value });
      return Promise.resolve(exitCode);
    },
  };
}

describe("targetFor", () => {
  it("is production unless asked for preview", () => {
    expect(targetFor([]).wranglerArguments).toEqual(["--name", "narrowleaf"]);
    expect(targetFor(["--preview"]).wranglerArguments).toEqual([
      "--env",
      "preview",
    ]);
  });
});

describe("inviteCodeProblem", () => {
  it("accepts a long code without spaces", () => {
    expect(inviteCodeProblem(code)).toBeNull();
  });

  it("refuses a short code and a code with whitespace", () => {
    expect(inviteCodeProblem("short")).toBe("Use at least 16 characters.");
    expect(inviteCodeProblem("has a space in it, long enough")).toBe(
      "The invite code can't contain spaces.",
    );
  });
});

describe("setInviteCode", () => {
  it("stores the code once both entries match, without printing it", async () => {
    const fake = dependencies([code, code]);
    const result = await setInviteCode(targetFor([]), fake);
    expect(result.exitCode).toBe(0);
    expect(fake.stored).toEqual([{ target: "production (narrowleaf)", code }]);
    expect(result.message).not.toContain(code);
    expect(result.message).toContain(String(code.length));
  });

  it("sets nothing when the entries differ", async () => {
    const fake = dependencies([code, `${code}x`]);
    const result = await setInviteCode(targetFor([]), fake);
    expect(result.exitCode).toBe(1);
    expect(fake.stored).toEqual([]);
    expect(result.message).not.toContain(code);
  });

  it("sets nothing for a code that is too short", async () => {
    const fake = dependencies(["short", "short"]);
    const result = await setInviteCode(targetFor([]), fake);
    expect(result.exitCode).toBe(1);
    expect(fake.stored).toEqual([]);
  });

  it("reports a Wrangler failure without the code", async () => {
    const fake = dependencies([code, code], 1);
    const result = await setInviteCode(targetFor([]), fake);
    expect(result.exitCode).toBe(1);
    expect(result.message).toContain("not set");
    expect(result.message).not.toContain(code);
  });
});
