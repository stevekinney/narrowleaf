import { expect, test } from "vitest";

test("continuous integration fails when a test fails", () => {
  expect(1).toBe(2);
});
