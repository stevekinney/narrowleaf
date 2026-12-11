/**
 * When an app was approved, to the minute, in the person's time zone: `Dec 9, 2026, 4:08 PM`. A
 * date alone can't tell two approvals of the same app apart, so the time is part of it.
 */
export function formatApprovalTime(
  timestamp: number,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}
