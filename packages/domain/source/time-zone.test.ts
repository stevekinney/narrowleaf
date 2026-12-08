import { describe, expect, it } from "vitest";
import { normalizeTimeZone } from "./time-zone.ts";

describe("normalizeTimeZone", () => {
  it.each(["America/New_York", "UTC", "Asia/Tokyo"])(
    "returns %s unchanged",
    (zone) => {
      expect(normalizeTimeZone(zone)).toBe(zone);
    },
  );

  it.each(["Not/AZone", "", "+01:00", null, 42, undefined])(
    "turns %j into UTC",
    (value) => {
      expect(normalizeTimeZone(value)).toBe("UTC");
    },
  );
});
