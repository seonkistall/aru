import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import {
  addShelfItem,
  aroundStart,
  chartWeeks,
  getShelf,
  getSkinLog,
  loggedThisWeek,
  logWeekNumber,
  removeShelfItem,
  saveSkinLog,
  SHELF_NAME_MAX,
  weekStart,
  weekTexture,
  weeklyReminderIcs,
  withCurrentType,
  type SkinLogEntry,
} from "@/lib/skin-log";
import { TEXTURE_KEYS } from "@/lib/texture-type";

const DAY = 86_400_000;
const wednesday = new Date(2026, 11, 23, 15, 0).getTime();
const entry = (ts: number, over: Partial<SkinLogEntry> = {}): SkinLogEntry => ({ ts, base: "dew", shine: 1, thirst: 1, quick: 1, ...over });

let data: Map<string, string>;
let full = false;
beforeEach(() => {
  data = new Map();
  full = false;
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new DOMException("full", "QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
  vi.stubGlobal("window", { localStorage: storage });
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => vi.unstubAllGlobals());

describe("the weekly log", () => {
  it("starts a week on Monday at midnight, Sunday night included in the week before", () => {
    const monday = new Date(2026, 11, 21).getTime();
    expect(weekStart(wednesday)).toBe(monday);
    expect(weekStart(monday)).toBe(monday);
    expect(weekStart(new Date(2026, 11, 27, 23, 59).getTime())).toBe(monday);
    expect(weekStart(new Date(2026, 11, 28).getTime())).toBe(new Date(2026, 11, 28).getTime());
  });

  it("keeps one row per week: logging again replaces this week's and leaves last week's", () => {
    saveSkinLog(entry(wednesday - 7 * DAY, { shine: 0 }));
    saveSkinLog(entry(wednesday, { shine: 2 }));
    saveSkinLog(entry(wednesday + DAY, { shine: 1 }));
    expect(getSkinLog().map((row) => row.shine)).toEqual([0, 1]);
    expect(loggedThisWeek(getSkinLog(), wednesday)?.shine).toBe(1);
    expect(loggedThisWeek(getSkinLog(), wednesday + 7 * DAY)).toBeNull();
  });

  it("draws every calendar week up to this one, gaps included, and stops at twelve", () => {
    const starts = (log: SkinLogEntry[], now = wednesday) => chartWeeks(log, now).weeks.map((week) => Boolean(week.entry));
    expect(chartWeeks([], wednesday).weeks).toEqual([]);
    expect(starts([entry(wednesday - 21 * DAY), entry(wednesday)])).toEqual([true, false, false, true]);
    // Logged last week and the week before, not yet this week: this week is there, empty.
    expect(starts([entry(wednesday - 14 * DAY), entry(wednesday - 7 * DAY)])).toEqual([true, true, false]);
    // Seven weeks away: the title says "last n weeks", so they are counted and drawn.
    expect(starts([entry(wednesday - 56 * DAY), entry(wednesday - 49 * DAY)])).toEqual([true, true, false, false, false, false, false, false, false]);
    const long = chartWeeks([entry(wednesday - 200 * DAY), entry(wednesday - 7 * DAY), entry(wednesday)], wednesday);
    expect(long.weeks.at(-1)).toEqual({ start: weekStart(wednesday), entry: entry(wednesday) });
    expect(long.current).toBe(true);
    expect(chartWeeks(Array.from({ length: 30 }, (_, i) => entry(wednesday - (29 - i) * 7 * DAY)), wednesday).weeks).toHaveLength(12);
  });

  it("shows the weeks that were logged to someone back after more than twelve, and does not call them the last", () => {
    const { weeks, current } = chartWeeks([entry(wednesday - 207 * DAY), entry(wednesday - 200 * DAY)], wednesday);
    expect(current).toBe(false);
    expect(weeks.map((week) => Boolean(week.entry))).toEqual([true, true]);
    // One new week does not make "the last n weeks" out of eleven empty ones, nor push the
    // earlier entries off a chart that is titled after them.
    const again = chartWeeks([entry(wednesday - 207 * DAY), entry(wednesday - 200 * DAY), entry(wednesday)], wednesday);
    expect(again.current).toBe(false);
    expect(again.weeks.map((week) => week.entry?.ts)).toEqual([wednesday - 207 * DAY, wednesday - 200 * DAY, wednesday]);
    const many = Array.from({ length: 15 }, (_, i) => entry(wednesday - (45 - i) * 7 * DAY));
    expect(chartWeeks(many, wednesday).weeks.map((week) => week.entry)).toEqual(many.slice(-12));
  });

  it("measures this week from the type as it is now, and older weeks from the one they had", () => {
    const log = [entry(wednesday - 7 * DAY), entry(wednesday)];
    expect(withCurrentType(log, wednesday, "balm").map((row) => row.base)).toEqual(["dew", "balm"]);
    expect(withCurrentType(log, wednesday, null)).toEqual(log);
  });

  it("counts two rows as one week when a change of time zone puts them in one, and keeps both", () => {
    const older = entry(wednesday - DAY, { shine: 0 });
    const rows = [entry(wednesday - 14 * DAY), older, entry(wednesday)];
    data.set(DEVICE_DATA_KEY.skinLog, JSON.stringify(rows));
    expect(getSkinLog()).toEqual([rows[0], rows[2]]);
    expect(aroundStart([...getSkinLog(), entry(wednesday + 14 * DAY), entry(wednesday + 21 * DAY)], wednesday + 7 * DAY)?.before).toBe(2);
    // Back in the first time zone they are two weeks again, so saving another must not drop one.
    saveSkinLog(entry(wednesday + 7 * DAY));
    expect(JSON.parse(data.get(DEVICE_DATA_KEY.skinLog)!)).toHaveLength(4);
  });

  it("drops rows whose shape it does not know instead of throwing on them", () => {
    data.set(DEVICE_DATA_KEY.skinLog, JSON.stringify([null, 3, { ts: "x" }, { ...entry(1), shine: 7 }, { ...entry(1), base: "lava" }, entry(wednesday)]));
    expect(getSkinLog()).toEqual([entry(wednesday)]);
    data.set(DEVICE_DATA_KEY.skinLog, "{not json");
    expect(getSkinLog()).toEqual([]);
  });

  it("says so when the browser would not store it", () => {
    full = true;
    expect(saveSkinLog(entry(wednesday))).toBe(false);
    expect(addShelfItem("Serum", wednesday)).toBeNull();
  });

  it("shows an all-as-usual week as the visitor's own type", () => {
    for (const base of TEXTURE_KEYS) expect(weekTexture(entry(wednesday, { base }))).toBe(base);
  });
});

describe("the shelf", () => {
  it("adds, trims, lists newest first and removes one item", () => {
    addShelfItem("  Toner  ", wednesday - 3 * DAY);
    const serum = addShelfItem("S".repeat(SHELF_NAME_MAX + 20), wednesday)!;
    expect(addShelfItem("   ", wednesday)).toBeNull();
    expect(getShelf().map((item) => item.name)).toEqual(["S".repeat(SHELF_NAME_MAX), "Toner"]);
    removeShelfItem(serum.id);
    expect(getShelf().map((item) => item.name)).toEqual(["Toner"]);
  });

  it("makes room for a new item by dropping the oldest one, not the newest", () => {
    data.set(DEVICE_DATA_KEY.shelf, JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, ts: wednesday - i * DAY }))));
    addShelfItem("New", wednesday + DAY);
    const names = getShelf().map((item) => item.name);
    expect(names).toHaveLength(60);
    expect(names.slice(0, 2)).toEqual(["New", "P0"]);
    expect(names).not.toContain("P59");
  });
});

describe("the weeks around a start date", () => {
  const start = wednesday;
  const weeks = (offsets: number[], over: Partial<SkinLogEntry>) => offsets.map((week) => entry(start + week * 7 * DAY, over));

  it("shows nothing until there are two weeks on each side", () => {
    expect(aroundStart([...weeks([-1], {}), ...weeks([1, 2], {})], start)).toBeNull();
    expect(aroundStart([...weeks([-2, -1], {}), ...weeks([1], {})], start)).toBeNull();
  });

  it("counts only the weeks marked more than usual, and leaves out the week it was started", () => {
    const log = [...weeks([-2, -1], { shine: 2 }), ...weeks([0], { shine: 2 }), ...weeks([1, 2], { shine: 0 })];
    expect(aroundStart(log, start)).toEqual({ before: 2, after: 2, more: { shine: { before: 2, after: 0 }, thirst: { before: 0, after: 0 }, quick: { before: 0, after: 0 } } });
  });

  it("looks at four weeks at most on each side, the nearest ones", () => {
    const log = [...weeks([-6, -5], { quick: 2 }), ...weeks([-4, -3, -2, -1], {}), ...weeks([1, 2, 3, 4], {}), ...weeks([5], { quick: 2 })];
    expect(aroundStart(log, start)).toMatchObject({ before: 4, after: 4, more: { quick: { before: 0, after: 0 } } });
  });
});

describe("the calendar file", () => {
  const ics = weeklyReminderIcs({ title: "Skin log; week, one", url: "https://example.test/log", now: wednesday });

  it("repeats weekly from next week and stops by itself", () => {
    expect(ics).toContain("RRULE:FREQ=WEEKLY;COUNT=12");
    expect(ics).toContain("DTSTART:20261230T210000");
  });

  it("escapes the text a calendar would otherwise read as syntax, and ends lines the way the format asks", () => {
    expect(ics).toContain("SUMMARY:Skin log\\; week\\, one");
    expect(ics.split("\r\n").every((line) => !line.includes("\n"))).toBe(true);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("which week of the log it is", () => {
  it("counts calendar weeks from the first one logged, whatever was skipped between", () => {
    expect(logWeekNumber([], wednesday)).toBe(1);
    const log = [entry(wednesday)];
    const monday = weekStart(wednesday);
    expect(logWeekNumber(log, monday)).toBe(1);
    expect(logWeekNumber(log, monday + 7 * DAY - 1)).toBe(1);
    expect(logWeekNumber(log, monday + 7 * DAY)).toBe(2);
    // The fourth week, with the second and third never logged.
    expect(logWeekNumber(log, monday + 21 * DAY)).toBe(4);
    expect(logWeekNumber([entry(wednesday), entry(wednesday + 14 * DAY)], monday + 28 * DAY - 1)).toBe(4);
  });
});
