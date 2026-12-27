import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import {
  addShelfItem,
  aroundStart,
  getShelf,
  getSkinLog,
  loggedThisWeek,
  removeShelfItem,
  saveSkinLog,
  SHELF_NAME_MAX,
  weekSpan,
  weekStart,
  weekTexture,
  weeklyReminderIcs,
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

  it("counts the weeks a chart covers by the calendar, gaps included, and stops at twelve", () => {
    expect(weekSpan([])).toBe(0);
    expect(weekSpan([entry(wednesday)])).toBe(1);
    expect(weekSpan([entry(wednesday - 21 * DAY), entry(wednesday)])).toBe(4);
    expect(weekSpan([entry(wednesday - 200 * DAY), entry(wednesday)])).toBe(12);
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
