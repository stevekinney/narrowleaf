import { expect, it } from "vitest";
import { shouldFocusOnLoad } from "./should-focus-on-load.ts";

const body = { tagName: "BODY" };
const firstPageWithMouse = {
  onLaterPage: false,
  precisePointer: true,
  activeElement: body,
  body,
};

it("focuses the field on the first page, with a precise pointer and nothing focused", () => {
  expect(shouldFocusOnLoad(firstPageWithMouse)).toBe(true);
});

it("treats a page with no active element as having none focused", () => {
  expect(
    shouldFocusOnLoad({ ...firstPageWithMouse, activeElement: null }),
  ).toBe(true);
});

it("leaves a later page alone", () => {
  expect(shouldFocusOnLoad({ ...firstPageWithMouse, onLaterPage: true })).toBe(
    false,
  );
});

it("leaves a touch screen alone, so the keyboard stays shut", () => {
  expect(
    shouldFocusOnLoad({ ...firstPageWithMouse, precisePointer: false }),
  ).toBe(false);
});

it("keeps focus that is already on another element", () => {
  const link = { tagName: "A" };
  expect(
    shouldFocusOnLoad({ ...firstPageWithMouse, activeElement: link }),
  ).toBe(false);
});
