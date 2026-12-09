import { expect, test } from "vitest";
import { completeOutcome } from "./complete-outcome.ts";

test("nothing heard yet, or something that isn't a completion, is none", () => {
  expect(completeOutcome(undefined)).toBe("none");
  expect(completeOutcome(null)).toBe("none");
  expect(completeOutcome("text")).toBe("none");
  expect(completeOutcome({ fieldErrors: {} })).toBe("none");
  expect(completeOutcome({ error: "something-new" })).toBe("none");
});

test("a success is ok, whether or not it was already done", () => {
  expect(completeOutcome({ ok: true, alreadyDone: false })).toBe("ok");
  expect(completeOutcome({ ok: true, alreadyDone: true })).toBe("ok");
});

test("not-found and session-ended get their own handling", () => {
  expect(completeOutcome({ error: "not-found" })).toBe("not-found");
  expect(completeOutcome({ error: "session-ended" })).toBe("session-ended");
});

test("unavailable, rate-limited and invalid can be tried again", () => {
  for (const error of ["unavailable", "rate-limited", "invalid"]) {
    expect(completeOutcome({ error })).toBe("failed");
  }
});
