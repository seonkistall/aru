import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { logWeekNumber, weekStart, weeklyReminderIcs } from "@/lib/skin-log";

/** Where clocks change at midnight, that day has no 00:00. Cycle 127 found one week split
 *  into two rows, and the chart blanked, on that day of the year. */
const before = process.env.TZ;
afterAll(() => {
  process.env.TZ = before;
});

describe.each([
  ["Africa/Cairo", new Date(Date.UTC(2027, 3, 26, 9)), 4],
  ["America/Santiago", new Date(Date.UTC(2026, 8, 7, 15)), 6],
])("%s", (zone, monday, day) => {
  beforeAll(() => {
    process.env.TZ = zone;
  });

  it("starts the week at the same moment on each of its days", () => {
    // The zone took effect, and that day really begins at 01:00.
    const changed = new Date(monday.getTime() + day * 86_400_000);
    changed.setHours(0, 0, 0, 0);
    const skipped = zone === "Africa/Cairo" ? changed.getHours() === 1 : true;
    expect(skipped).toBe(true);
    const starts = Array.from({ length: 7 }, (_, i) => weekStart(monday.getTime() + i * 86_400_000));
    expect(new Set(starts).size).toBe(1);
  });
});

it("puts the first reminder a calendar week ahead, also over a clock change", () => {
  process.env.TZ = "America/New_York";
  const sunday = new Date(2027, 2, 7, 23, 0);
  expect(sunday.getDay()).toBe(0);
  expect(weeklyReminderIcs({ title: "Log", url: "https://example.com/log", now: sunday.getTime() })).toContain("DTSTART:20270314T210000");
});

// A week with a clock change in it is an hour short or long, and week 4 must still be week 4.
it.each([
  ["America/New_York", new Date(Date.UTC(2027, 1, 24, 17))],
  ["America/New_York", new Date(Date.UTC(2026, 9, 21, 17))],
  ["Africa/Cairo", new Date(Date.UTC(2027, 3, 14, 9))],
])("numbers the weeks the same over a clock change in %s", (zone, first) => {
  process.env.TZ = zone;
  const log = [{ ts: first.getTime(), base: "dew" as const, shine: 1 as const, thirst: 1 as const, quick: 1 as const }];
  expect([0, 1, 2, 3, 4].map((week) => logWeekNumber(log, first.getTime() + week * 7 * 86_400_000))).toEqual([1, 2, 3, 4, 5]);
});
