import { expect, test } from "vitest";
import { formatTaskCount } from "./format-task-count.ts";

test.each([
  [0, "0", "0 tasks"],
  [1, "1", "1 task"],
  [25, "25", "25 tasks"],
  [999, "999", "999 tasks"],
  [1000, "999+", "more than 999 tasks"],
])("%i tasks", (total, badge, description) => {
  expect(formatTaskCount(total)).toEqual({ badge, description });
});
