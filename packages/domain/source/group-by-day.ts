import {
  calendarDate,
  formatTaskTime,
  type CalendarDate,
} from "./format-task-time.ts";
import type { Task } from "./task.ts";

export type DayGroup<Item extends Task = Task> = {
  label: string;
  items: { task: Item; meta: string }[];
};

function formatterFor(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", { timeZone, ...options });
}

/** Everything that depends on the zone, built once per call. */
function dayFormatters(timeZone: string) {
  return {
    parts: formatterFor(timeZone, {
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }),
    clock: formatterFor(timeZone, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }),
    sameYear: formatterFor(timeZone, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
    earlierYear: formatterFor(timeZone, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
  };
}

type Formatters = ReturnType<typeof dayFormatters>;

type Position = { day: CalendarDate; today: CalendarDate; timestamp: number };

function dayLabel(
  { day, today, timestamp }: Position,
  formatters: Formatters,
): string {
  if (day.dayNumber >= today.dayNumber) return "Today";
  if (day.dayNumber === today.dayNumber - 1) return "Yesterday";
  const formatter =
    day.year === today.year ? formatters.sameYear : formatters.earlierYear;
  return formatter.format(timestamp);
}

/**
 * Today reads as a clock time; `formatTaskTime` would say `5 min ago` or `just now`, which a
 * grouped list under a `Today` heading doesn't need.
 */
function rowMeta(
  label: string,
  timestamp: number,
  clock: { now: number; timeZone: string; formatter: Intl.DateTimeFormat },
): string {
  if (label === "Today") {
    const time = clock.formatter
      .format(timestamp)
      .replaceAll(String.fromCharCode(0x202f), " ");
    return `Completed at ${time}`;
  }
  return `Completed ${formatTaskTime(timestamp, clock.now, clock.timeZone)}`;
}

/**
 * Completed tasks as runs of consecutive tasks on one calendar day in `timeZone`, which must be a
 * valid IANA name (an invalid one throws a RangeError). A day after today counts as today, for a
 * clock that runs ahead. `now` is an argument so a test can fix it.
 */
export function groupByDay<Item extends Task>(
  tasks: Item[],
  now: number,
  timeZone: string,
): DayGroup<Item>[] {
  const formatters = dayFormatters(timeZone);
  const today = calendarDate(formatters.parts, now);
  const clock = { now, timeZone, formatter: formatters.clock };
  const groups: DayGroup<Item>[] = [];
  for (const task of tasks) {
    const timestamp = task.completedAt ?? task.createdAt;
    const day = calendarDate(formatters.parts, timestamp);
    // One label per day, and "Today" covers every day from today on, so equal labels in a row
    // are one day.
    const label = dayLabel({ day, today, timestamp }, formatters);
    const item = { task, meta: rowMeta(label, timestamp, clock) };
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}
