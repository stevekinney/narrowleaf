import { expect, it } from "vitest";
import { mergeFailedText } from "./merge-failed-text.ts";

it("returns the failed text when nothing was typed", () => {
  expect(mergeFailedText("a", "")).toBe("a");
});

it("puts the failed text first, then one space, then what was typed", () => {
  expect(mergeFailedText("a", "b")).toBe("a b");
});
