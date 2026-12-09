import { describe, expect, it } from "vitest";
import { formatPasskeyDate } from "./format-passkey-date.ts";

const newYork = "America/New_York";
const now = Date.parse("2026-12-08T17:30:00Z");

function label(timestamp: string, nowText?: string, zone = newYork): string {
  const at = nowText === undefined ? now : Date.parse(nowText);
  return formatPasskeyDate(Date.parse(timestamp), at, zone);
}

describe("formatPasskeyDate", () => {
  it("reads just now under a minute, and for the future", () => {
    expect(label("2026-12-08T17:29:30Z")).toBe("just now");
    expect(label("2026-12-08T17:45:00Z")).toBe("just now");
  });

  it("reads today for earlier on the same local day", () => {
    expect(label("2026-12-08T17:29:00Z")).toBe("today");
    expect(label("2026-12-08T14:00:00Z")).toBe("today");
  });

  it("reads yesterday across local midnight, not UTC midnight", () => {
    // 11:50 PM on Dec 7 in New York, with now at 12:10 AM on Dec 8.
    expect(label("2026-12-08T04:50:00Z", "2026-12-08T05:10:00Z")).toBe(
      "yesterday",
    );
    // 9:00 PM on Dec 7 in New York is already Dec 8 in UTC.
    expect(label("2026-12-08T02:00:00Z")).toBe("yesterday");
  });

  it("names a date earlier this year, and one from an earlier year", () => {
    expect(label("2026-12-03T17:00:00Z")).toBe("Dec 3");
    expect(label("2025-12-03T17:00:00Z")).toBe("Dec 3, 2025");
  });

  it("reads the same instant in its own zone's day", () => {
    const timestamp = "2026-12-07T20:00:00Z";
    expect(label(timestamp, "2026-12-08T05:10:00Z", newYork)).toBe("yesterday");
    expect(label(timestamp, "2026-12-08T05:10:00Z", "Pacific/Auckland")).toBe(
      "today",
    );
  });

  it("reaches yesterday across the year end", () => {
    expect(label("2026-12-31T20:00:00Z", "2027-01-01T15:00:00Z")).toBe(
      "yesterday",
    );
    expect(label("2026-12-30T20:00:00Z", "2027-01-01T15:00:00Z")).toBe(
      "Dec 30, 2026",
    );
  });
});
