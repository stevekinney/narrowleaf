import { expect, test } from "vitest";
import { guardRefuses } from "./development-guard.ts";

test("a production build with the development user set refuses", () => {
  expect(guardRefuses({ NARROWLEAF_DEV_USER: "dev-alex" }, false)).toBe(true);
});

test("a development build never refuses", () => {
  expect(guardRefuses({ NARROWLEAF_DEV_USER: "dev-alex" }, true)).toBe(false);
});

test("an unset or empty variable doesn't refuse", () => {
  expect(guardRefuses({}, false)).toBe(false);
  expect(guardRefuses({ NARROWLEAF_DEV_USER: "" }, false)).toBe(false);
});
