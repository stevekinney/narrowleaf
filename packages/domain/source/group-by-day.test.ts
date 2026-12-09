import { describe, expect, it } from "vitest";
import { groupByDay } from "./group-by-day.ts";
import type { Task } from "./task.ts";

const narrowSpace = String.fromCharCode(0x202f);
const newYork = "America/New_York";
const now = Date.parse("2026-12-08T17:30:00Z");

function done(completed: string, title = completed): Task {
  const completedAt = Date.parse(completed);
  return {
    id: `id-${title}`,
    title,
    status: "done",
    createdAt: completedAt - 1000,
    completedAt,
    version: 1,
  };
}

function summarize(
  completed: string[],
  options: { now?: string; zone?: string } = {},
) {
  const groups = groupByDay(
    completed.map((text) => done(text)),
    options.now === undefined ? now : Date.parse(options.now),
    options.zone ?? newYork,
  );
  for (const group of groups) {
    expect(group.label).not.toContain(narrowSpace);
    for (const item of group.items)
      expect(item.meta).not.toContain(narrowSpace);
  }
  return groups.map((group) => ({
    label: group.label,
    metas: group.items.map((item) => item.meta),
  }));
}

describe("groupByDay", () => {
  it("labels today, yesterday, a date this year and a date in an earlier year", () => {
    expect(
      summarize([
        "2026-12-08T16:00:00Z",
        "2026-12-07T15:00:00Z",
        "2026-12-06T16:00:00Z",
        "2025-12-06T16:00:00Z",
      ]),
    ).toEqual([
      { label: "Today", metas: ["Completed at 11:00 AM"] },
      { label: "Yesterday", metas: ["Completed yesterday at 10:00 AM"] },
      { label: "Sunday, December 6", metas: ["Completed Dec 6 at 11:00 AM"] },
      {
        label: "Saturday, December 6, 2025",
        metas: ["Completed Dec 6, 2025 at 11:00 AM"],
      },
    ]);
  });

  it("reads a task completed minutes ago as a time, not as minutes ago", () => {
    expect(summarize(["2026-12-08T17:25:00Z"])).toEqual([
      { label: "Today", metas: ["Completed at 12:25 PM"] },
    ]);
  });

  it("cuts days at local midnight, not at UTC midnight", () => {
    expect(summarize(["2026-12-08T03:00:00Z"])).toEqual([
      { label: "Yesterday", metas: ["Completed yesterday at 10:00 PM"] },
    ]);
    expect(summarize(["2026-12-08T05:30:00Z"])).toEqual([
      { label: "Today", metas: ["Completed at 12:30 AM"] },
    ]);
  });

  it("puts the second before and after local midnight in different groups", () => {
    expect(summarize(["2026-12-08T05:00:00Z", "2026-12-08T04:59:59Z"])).toEqual(
      [
        { label: "Today", metas: ["Completed at 12:00 AM"] },
        { label: "Yesterday", metas: ["Completed yesterday at 11:59 PM"] },
      ],
    );
  });

  it("keeps two tasks on one day together, in the input's order", () => {
    const groups = groupByDay(
      [
        done("2026-12-08T16:00:00Z", "first"),
        done("2026-12-08T15:00:00Z", "second"),
      ],
      now,
      newYork,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((item) => item.task.title)).toEqual([
      "first",
      "second",
    ]);
  });

  it("makes two groups of one day when another day sits between them", () => {
    expect(
      summarize([
        "2026-12-08T16:00:00Z",
        "2026-12-07T16:00:00Z",
        "2026-12-08T15:00:00Z",
      ]).map((group) => group.label),
    ).toEqual(["Today", "Yesterday", "Today"]);
  });

  it("gives no groups for no tasks", () => {
    expect(groupByDay([], now, newYork)).toEqual([]);
  });

  it("lets the minutes rule win just after midnight", () => {
    expect(
      summarize(["2026-12-08T04:50:00Z"], { now: "2026-12-08T05:10:00Z" }),
    ).toEqual([{ label: "Yesterday", metas: ["Completed 20 min ago"] }]);
  });

  it("counts yesterday across a month end and a year end", () => {
    expect(
      summarize(["2026-11-30T20:00:00Z"], { now: "2026-12-01T17:30:00Z" }),
    ).toEqual([
      { label: "Yesterday", metas: ["Completed yesterday at 3:00 PM"] },
    ]);
    expect(
      summarize(["2026-12-31T20:00:00Z", "2026-12-30T20:00:00Z"], {
        now: "2027-01-01T17:30:00Z",
      }),
    ).toEqual([
      { label: "Yesterday", metas: ["Completed yesterday at 3:00 PM"] },
      {
        label: "Wednesday, December 30, 2026",
        metas: ["Completed Dec 30, 2026 at 3:00 PM"],
      },
    ]);
  });

  it("treats a task completed after now as today", () => {
    expect(summarize(["2026-12-08T18:30:00Z"])).toEqual([
      { label: "Today", metas: ["Completed at 1:30 PM"] },
    ]);
  });

  it("treats a task completed on a later day as today, with its own time", () => {
    expect(summarize(["2026-12-10T18:30:00Z", "2026-12-08T16:00:00Z"])).toEqual(
      [
        {
          label: "Today",
          metas: ["Completed at 1:30 PM", "Completed at 11:00 AM"],
        },
      ],
    );
  });

  it("takes the day in the person's zone", () => {
    expect(summarize(["2026-12-08T15:30:00Z"], { zone: "Asia/Tokyo" })).toEqual(
      [{ label: "Today", metas: ["Completed at 12:30 AM"] }],
    );
    expect(summarize(["2026-12-08T14:00:00Z"], { zone: "Asia/Tokyo" })).toEqual(
      [{ label: "Yesterday", metas: ["Completed yesterday at 11:00 PM"] }],
    );
  });

  it("falls back to the creation time when a task has no completion time", () => {
    const open: Task = { ...done("2026-12-07T15:00:00Z"), completedAt: null };
    const [group] = groupByDay([open], now, newYork);
    expect(group?.label).toBe("Yesterday");
  });

  it("throws a RangeError for a zone that isn't one", () => {
    expect(() =>
      groupByDay([done("2026-12-08T16:00:00Z")], now, "Not/AZone"),
    ).toThrow(RangeError);
  });
});
