import { describe, expect, it } from "vitest";
import { decide, type Answers } from "./decide.ts";

const clearNo = 0.05;
const clearYes = 0.95;
const unsettled = 0.5;

function answersWith(overrides: Partial<Answers>): Answers {
  return {
    copy_only: clearNo,
    dependency_bump: clearNo,
    development_tooling: clearNo,
    small_tweak: clearNo,
    new_runtime_package: clearNo,
    authorization: clearNo,
    stored_data: clearNo,
    user_journey: clearNo,
    open_choice: clearNo,
    several_changes: clearNo,
    ...overrides,
  };
}

describe("decide", () => {
  it("takes the fast path for a clear small change with no disqualifier", () => {
    const verdict = decide(answersWith({ copy_only: clearYes }));
    expect(verdict).toEqual({
      path: "fast",
      qualifiedBy: ["copy_only"],
      reasons: [],
    });
  });

  it("takes the full path when no kind of small change is a clear yes", () => {
    const verdict = decide(answersWith({ small_tweak: unsettled }));
    expect(verdict.path).toBe("full");
    expect(verdict.reasons).toContain("no kind of small change is a clear yes");
  });

  it("takes the full path when any disqualifier is a clear yes", () => {
    const verdict = decide(
      answersWith({ small_tweak: clearYes, authorization: clearYes }),
    );
    expect(verdict.path).toBe("full");
    expect(verdict.reasons).toEqual(["authorization is yes (0.95)"]);
  });

  it("takes the full path when a disqualifier is unsettled", () => {
    const verdict = decide(
      answersWith({
        dependency_bump: clearYes,
        new_runtime_package: unsettled,
      }),
    );
    expect(verdict.path).toBe("full");
    expect(verdict.reasons).toEqual([
      "new_runtime_package is unsettled (0.50)",
    ]);
  });

  it("treats the thresholds themselves as unsettled", () => {
    expect(decide(answersWith({ copy_only: 0.7 })).path).toBe("full");
    expect(
      decide(answersWith({ copy_only: clearYes, user_journey: 0.3 })).path,
    ).toBe("full");
  });
});
