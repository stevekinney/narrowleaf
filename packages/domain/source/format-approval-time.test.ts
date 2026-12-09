import { expect, test } from "vitest";
import { formatApprovalTime } from "./format-approval-time.ts";

const moment = Date.UTC(2026, 11, 9, 22, 8, 30);

test("shows the date and the minute in the person's time zone", () => {
  expect(formatApprovalTime(moment, "UTC")).toMatch(
    /^Dec 9, 2026, 10:08\s?PM$/,
  );
  expect(formatApprovalTime(moment, "America/Denver")).toMatch(
    /^Dec 9, 2026, 3:08\s?PM$/,
  );
});

test("tells two approvals a minute apart apart", () => {
  expect(formatApprovalTime(moment, "UTC")).not.toBe(
    formatApprovalTime(moment + 60_000, "UTC"),
  );
});
