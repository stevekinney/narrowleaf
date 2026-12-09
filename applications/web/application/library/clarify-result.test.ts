import { expect, test } from "vitest";
import { readClarifyResult } from "./clarify-result.ts";

test("nothing, or something unrelated, is no feedback", () => {
  expect(readClarifyResult(undefined)).toEqual({ kind: "none" });
  expect(readClarifyResult(null)).toEqual({ kind: "none" });
  expect(readClarifyResult("text")).toEqual({ kind: "none" });
  expect(readClarifyResult({ ok: true })).toEqual({ kind: "none" });
  expect(readClarifyResult({ error: "invalid" })).toEqual({ kind: "none" });
});

test("a validation message comes back with the draft", () => {
  expect(
    readClarifyResult({
      fieldErrors: { title: "Enter your next action." },
      values: { title: "  " },
    }),
  ).toEqual({
    kind: "field",
    message: "Enter your next action.",
    draft: "  ",
  });
  expect(
    readClarifyResult({
      fieldErrors: { title: "Keep it under 500 characters." },
      values: { title: "long" },
    }),
  ).toMatchObject({ kind: "field", draft: "long" });
  expect(
    readClarifyResult({ fieldErrors: { title: "Something else" }, values: {} }),
  ).toEqual({ kind: "none" });
});

test("a 503 and a 429 offer Try again with the draft and their own copy", () => {
  expect(
    readClarifyResult({ error: "unavailable", values: { title: "Keep me" } }),
  ).toEqual({
    kind: "retry",
    message: "Couldn’t save your next action. Try again.",
    draft: "Keep me",
  });
  expect(
    readClarifyResult({ error: "rate-limited", values: { title: "Keep me" } }),
  ).toEqual({
    kind: "retry",
    message: "Too many changes. Try again shortly.",
    draft: "Keep me",
  });
  expect(readClarifyResult({ error: "unavailable" })).toMatchObject({
    kind: "retry",
    draft: "",
  });
});

test("a gone capture and an ended session move the person on", () => {
  expect(readClarifyResult({ error: "not-found" })).toEqual({ kind: "gone" });
  expect(readClarifyResult({ error: "session-ended" })).toEqual({
    kind: "session-ended",
  });
});
