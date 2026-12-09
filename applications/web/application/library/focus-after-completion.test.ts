import { expect, test } from "vitest";
import {
  focusFallbackIds,
  focusTargetAfterCompletion,
} from "./focus-after-completion.ts";

const none = new Set<string>();

test("the next row takes focus", () => {
  expect(focusTargetAfterCompletion(["c", "b", "a"], "b", none)).toBe("a");
  expect(focusTargetAfterCompletion(["c", "b", "a"], "c", none)).toBe("b");
});

test("the previous row takes focus when the last row left", () => {
  expect(focusTargetAfterCompletion(["c", "b", "a"], "a", none)).toBe("b");
});

test("nothing takes focus when the row was alone", () => {
  expect(focusTargetAfterCompletion(["a"], "a", none)).toBeNull();
});

test("unavailable rows are skipped forward and then backward", () => {
  const ids = ["d", "c", "b", "a"];
  expect(focusTargetAfterCompletion(ids, "c", new Set(["b"]))).toBe("a");
  expect(focusTargetAfterCompletion(ids, "c", new Set(["b", "a"]))).toBe("d");
  expect(focusTargetAfterCompletion(ids, "b", new Set(["a", "c"]))).toBe("d");
});

test("nothing takes focus when every other row is unavailable", () => {
  expect(
    focusTargetAfterCompletion(["c", "b", "a"], "b", new Set(["a", "c"])),
  ).toBeNull();
});

test("an id that isn't in the list gives nothing", () => {
  expect(focusTargetAfterCompletion(["b", "a"], "z", none)).toBeNull();
  expect(focusTargetAfterCompletion([], "z", none)).toBeNull();
});

test("with no row left the Inbox goes to its capture field, and Focus to its heading", () => {
  expect(focusFallbackIds("inbox", false)).toEqual(["capture", "main"]);
  expect(focusFallbackIds("inbox", true)).toEqual(["main"]);
  expect(focusFallbackIds("focus", false)).toEqual(["focus-heading", "main"]);
  expect(focusFallbackIds("focus", true)).toEqual(["focus-heading", "main"]);
});
