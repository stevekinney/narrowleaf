import { graphemeLength } from "@narrowleaf/domain/normalize-title";
import { expect, test } from "vitest";
import { sampleTaskTitles } from "./sample-task-titles.ts";

test("there are 25 distinct titles that fit the title cap", () => {
  expect(sampleTaskTitles).toHaveLength(25);
  expect(new Set(sampleTaskTitles).size).toBe(25);
  for (const title of sampleTaskTitles) {
    expect(graphemeLength(title)).toBeGreaterThanOrEqual(1);
    expect(graphemeLength(title)).toBeLessThanOrEqual(500);
  }
});

test("the long ones come first", () => {
  expect(sampleTaskTitles[0]).toMatch(/^Call the bank/);
  expect(sampleTaskTitles[1]).toMatch(/^https:\/\/example\.com\/articles/);
});
