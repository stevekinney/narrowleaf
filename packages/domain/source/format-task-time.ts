const millisecondsPerMinute = 60_000;
const millisecondsPerHour = 3_600_000;
const millisecondsPerDay = 86_400_000;

export type CalendarDate = { year: number; dayNumber: number };

/** The year and the day count of `timestamp`, read from a formatter that has year, month and day. */
export function calendarDate(
  formatter: Intl.DateTimeFormat,
  timestamp: number,
): CalendarDate {
  const parts = formatter.formatToParts(timestamp);
  const read = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value);
  const year = read("year");
  return {
    year,
    dayNumber: Math.floor(
      Date.UTC(year, read("month") - 1, read("day")) / millisecondsPerDay,
    ),
  };
}

/**
 * The text after "Captured " or "Completed ". Days and the year are taken in
 * `timeZone`, which must be a valid IANA name: an invalid one throws a
 * RangeError for every timestamp.
 */
export function formatTaskTime(
  timestamp: number,
  now: number,
  timeZone: string,
): string {
  const dayParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const sameYearDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  });
  const earlierYearDate = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const elapsed = now - timestamp;
  if (elapsed < millisecondsPerMinute) return "just now";
  if (elapsed < millisecondsPerHour) {
    return `${String(Math.floor(elapsed / millisecondsPerMinute))} min ago`;
  }

  const timeText = time.format(timestamp).replace(/\u202F/g, " ");
  const then = calendarDate(dayParts, timestamp);
  const today = calendarDate(dayParts, now);
  const daysAgo = today.dayNumber - then.dayNumber;

  if (daysAgo === 0) return `today at ${timeText}`;
  if (daysAgo === 1) return `yesterday at ${timeText}`;
  const dateFormatter =
    then.year === today.year ? sameYearDate : earlierYearDate;
  return `${dateFormatter.format(timestamp)} at ${timeText}`;
}
