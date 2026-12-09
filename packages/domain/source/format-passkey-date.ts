const millisecondsPerMinute = 60_000;

type CalendarDate = { year: number; month: number; day: number };

function calendarDate(
  formatter: Intl.DateTimeFormat,
  timestamp: number,
): CalendarDate {
  const parts = formatter.formatToParts(timestamp);
  const read = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

function sameDate(first: CalendarDate, second: CalendarDate): boolean {
  return (
    first.year === second.year &&
    first.month === second.month &&
    first.day === second.day
  );
}

/** The calendar day before `date`, by calendar arithmetic and never by subtracting 24 hours. */
function dayBefore(date: CalendarDate): CalendarDate {
  const earlier = new Date(Date.UTC(date.year, date.month - 1, date.day - 1));
  return {
    year: earlier.getUTCFullYear(),
    month: earlier.getUTCMonth() + 1,
    day: earlier.getUTCDate(),
  };
}

/**
 * Profile's `Added …` and `Last used …` text: date only, with days and the year taken in
 * `timeZone`, which must be a valid IANA name.
 */
export function formatPasskeyDate(
  timestamp: number,
  now: number,
  timeZone: string,
): string {
  if (now - timestamp < millisecondsPerMinute) return "just now";
  const dayParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const then = calendarDate(dayParts, timestamp);
  const today = calendarDate(dayParts, now);
  if (sameDate(then, today)) return "today";
  if (sameDate(then, dayBefore(today))) return "yesterday";
  const sameYear = then.year === today.year;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(timestamp);
}
