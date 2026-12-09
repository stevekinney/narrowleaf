import { expect, it } from "vitest";
import { visibleBanner } from "./visible-banner.ts";

it("shows nothing when the connection is fine", () => {
  expect(visibleBanner({ offline: false, sessionEnded: false })).toBeNull();
});

it("shows the offline banner when only offline", () => {
  expect(visibleBanner({ offline: true, sessionEnded: false })).toBe("offline");
});

it("shows the session-ended banner when the session ended", () => {
  expect(visibleBanner({ offline: false, sessionEnded: true })).toBe(
    "session-ended",
  );
});

it("shows only the session-ended banner when both apply", () => {
  expect(visibleBanner({ offline: true, sessionEnded: true })).toBe(
    "session-ended",
  );
});
