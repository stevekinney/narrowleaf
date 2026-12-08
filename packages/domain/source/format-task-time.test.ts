import { describe, expect, it } from "vitest";
import { formatTaskTime } from "./format-task-time.ts";

const newYork = "America/New_York";
const now = Date.parse("2026-12-08T17:30:00Z");

function label(timestamp: string, nowText?: string, zone = newYork): string {
  const at = nowText === undefined ? now : Date.parse(nowText);
  const output = formatTaskTime(Date.parse(timestamp), at, zone);
  expect(output).not.toContain("\u202F");
  return output;
}

describe("formatTaskTime", () => {
  it("reads just now under a minute, and for the future", () => {
    expect(formatTaskTime(now - 30_000, now, newYork)).toBe("just now");
    expect(formatTaskTime(now + 300_000, now, newYork)).toBe("just now");
  });

  it("counts whole minutes up to an hour", () => {
    expect(label("2026-12-08T17:29:00Z")).toBe("1 min ago");
    expect(label("2026-12-08T17:28:00Z")).toBe("2 min ago");
    expect(formatTaskTime(now - 3_599_000, now, newYork)).toBe("59 min ago");
  });

  it("switches to the calendar rules at exactly an hour", () => {
    expect(label("2026-12-08T16:30:00Z")).toBe("today at 11:30 AM");
  });

  it("reads today and yesterday in the person's zone", () => {
    expect(label("2026-12-08T14:12:00Z")).toBe("today at 9:12 AM");
    expect(label("2026-12-08T05:05:00Z")).toBe("today at 12:05 AM");
    expect(label("2026-12-07T23:40:00Z")).toBe("yesterday at 6:40 PM");
    expect(label("2026-12-08T04:30:00Z")).toBe("yesterday at 11:30 PM");
  });

  it("names the date within this year and an earlier year", () => {
    expect(label("2026-12-06T13:05:00Z")).toBe("Dec 6 at 8:05 AM");
    expect(label("2025-12-06T13:05:00Z")).toBe("Dec 6, 2025 at 8:05 AM");
  });

  it("lets minutes win across midnight", () => {
    const midnight = "2026-12-08T05:10:00Z";
    expect(label("2026-12-08T04:50:00Z", midnight)).toBe("20 min ago");
    expect(label("2026-12-08T03:50:00Z", midnight)).toBe(
      "yesterday at 10:50 PM",
    );
  });

  it("finds yesterday across a month end", () => {
    expect(label("2026-11-30T20:00:00Z", "2026-12-01T17:30:00Z")).toBe(
      "yesterday at 3:00 PM",
    );
  });

  it("takes the current year in the person's zone", () => {
    expect(label("2026-06-15T16:00:00Z", "2027-01-01T03:00:00Z")).toBe(
      "Jun 15 at 12:00 PM",
    );
  });

  it("works in another zone", () => {
    expect(label("2026-12-08T15:30:00Z", undefined, "Asia/Tokyo")).toBe(
      "today at 12:30 AM",
    );
    expect(label("2026-12-08T14:00:00Z", undefined, "Asia/Tokyo")).toBe(
      "yesterday at 11:00 PM",
    );
  });

  it("throws a RangeError for an invalid zone, even for just now", () => {
    expect(() => formatTaskTime(now - 30_000, now, "Not/AZone")).toThrow(
      RangeError,
    );
    expect(() => formatTaskTime(now - 7_200_000, now, "Not/AZone")).toThrow(
      RangeError,
    );
  });
});
