/**
 * The weekly skin log and the shelf beside it. On this device only.
 *
 * Each row answers three questions against the visitor's own usual, not against anyone
 * else: less / same / more. One row per calendar week (Monday start, local time); logging
 * again in the same week replaces that week's row.
 */
import { DEVICE_DATA_KEY } from "./device-data";
import { isTextureKey, textureFromAxes, axesOf, type Axis, type TextureKey } from "./texture-type";

export type LogLevel = 0 | 1 | 2;
export type SkinLogEntry = Record<Axis, LogLevel> & { ts: number; base: TextureKey };
export type ShelfItem = { id: string; name: string; ts: number };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_WEEKS = 156;
const MAX_SHELF = 60;
export const SHELF_NAME_MAX = 60;

function readList(key: string): unknown[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(key: string, value: unknown[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const isLevel = (n: unknown): n is LogLevel => n === 0 || n === 1 || n === 2;

function isEntry(value: unknown): value is SkinLogEntry {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return Number.isFinite(row.ts) && isTextureKey(row.base) && isLevel(row.shine) && isLevel(row.thirst) && isLevel(row.quick);
}

function isShelfItem(value: unknown): value is ShelfItem {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.name === "string" && row.name.length > 0 && Number.isFinite(row.ts);
}

/** Midnight on the Monday of that week, local time. */
export function weekStart(ts: number): number {
  const d = new Date(ts);
  // In one step. Clearing the hours first gives 01:00 on a day whose midnight a clock change
  // skips (Cairo, Santiago), and that hour stayed on the Monday it then counted back to.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
}

const storedRows = () => readList(DEVICE_DATA_KEY.skinLog).filter(isEntry).sort((a, b) => a.ts - b.ts);

/** Oldest first, one row per week. After a change of time zone two stored rows can fall in
 *  one week: the newer one is shown, and the older one stays stored for the way back. */
export function getSkinLog(): SkinLogEntry[] {
  return storedRows().filter((row, i, rows) => i === rows.length - 1 || weekStart(row.ts) !== weekStart(rows[i + 1].ts));
}

export function saveSkinLog(entry: SkinLogEntry): boolean {
  const week = weekStart(entry.ts);
  const rest = storedRows().filter((row) => weekStart(row.ts) !== week);
  return writeList(DEVICE_DATA_KEY.skinLog, [...rest, entry].slice(-MAX_WEEKS));
}

export function loggedThisWeek(log: SkinLogEntry[], now: number): SkinLogEntry | null {
  return rowOfWeek(log, weekStart(now));
}

/** Which week `now` is, counted from the first one logged: 1 in that week, 4 three weeks on. */
export function logWeekNumber(log: SkinLogEntry[], now: number): number {
  // Rounded: a week that crosses a clock change is an hour short or long.
  return log.length ? Math.round((weekStart(now) - weekStart(log[0].ts)) / WEEK_MS) + 1 : 1;
}

function rowOfWeek(log: SkinLogEntry[], week: number): SkinLogEntry | null {
  return log.find((row) => weekStart(row.ts) === week) ?? null;
}

/**
 * The log as this week's screens show it. "As usual" is measured from the visitor's type, so
 * when the test is retaken after the week was logged, this week follows the new type. Weeks
 * before it keep the type they were logged with, and so does this one once it is past: the
 * row itself is not rewritten.
 */
export function withCurrentType(log: SkinLogEntry[], now: number, base: TextureKey | null): SkinLogEntry[] {
  const week = weekStart(now);
  return base ? log.map((row) => (weekStart(row.ts) === week ? { ...row, base } : row)) : log;
}

const CHART_WEEKS = 12;
export type LogWeek = { start: number; entry: SkinLogEntry | null };

/**
 * The columns of the chart, oldest first: every calendar week up to this one, twelve at
 * most, with the missed ones in place. `current` is false for someone back after a longer
 * break, whose last twelve weeks hold fewer than two rows. They get the last twelve weeks
 * they did log, side by side: with the missed ones in place, one new week after a long
 * break pushed every earlier entry off the chart.
 */
export function chartWeeks(log: SkinLogEntry[], now: number): { weeks: LogWeek[]; current: boolean } {
  if (log.length === 0) return { weeks: [], current: true };
  const newest = log[log.length - 1].ts;
  // Counted on the calendar: a week that crosses a clock change is an hour short or long.
  const back = (end: number, n: number) => {
    const d = new Date(end);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n * 7).getTime();
  };
  const thisWeek = weekStart(Math.max(now, newest));
  const recent = log.filter((row) => weekStart(row.ts) >= back(thisWeek, CHART_WEEKS - 1));
  if (recent.length < 2) {
    return { weeks: log.slice(-CHART_WEEKS).map((entry) => ({ start: weekStart(entry.ts), entry })), current: false };
  }
  const span = Math.min(CHART_WEEKS, Math.round((thisWeek - weekStart(recent[0].ts)) / WEEK_MS) + 1);
  const weeks = Array.from({ length: span }, (_, i) => {
    const start = back(thisWeek, span - 1 - i);
    return { start, entry: rowOfWeek(log, start) };
  });
  return { weeks, current: true };
}

/** "Same as usual" keeps the side of the line their own type is on; less and more move it. */
export function weekTexture(entry: SkinLogEntry): TextureKey {
  const base = axesOf(entry.base);
  const side = (axis: Axis) => (entry[axis] === 1 ? base[axis] : entry[axis] === 2);
  return textureFromAxes({ shine: side("shine"), thirst: side("thirst"), quick: side("quick") });
}

export function getShelf(): ShelfItem[] {
  return readList(DEVICE_DATA_KEY.shelf).filter(isShelfItem).sort((a, b) => b.ts - a.ts);
}

export function addShelfItem(name: string, startedAt: number): ShelfItem | null {
  const clean = name.trim().slice(0, SHELF_NAME_MAX);
  if (!clean) return null;
  const item: ShelfItem = { id: `own-${Date.now()}-${Math.round(Math.random() * 1e6)}`, name: clean, ts: startedAt };
  return writeList(DEVICE_DATA_KEY.shelf, [item, ...getShelf()].slice(0, MAX_SHELF)) ? item : null;
}

export function removeShelfItem(id: string): boolean {
  return writeList(DEVICE_DATA_KEY.shelf, getShelf().filter((item) => item.id !== id));
}

export type AroundStart = { before: number; after: number; more: Record<Axis, { before: number; after: number }> };

/**
 * How many of the last (up to) four logged weeks before a product was started, and of the
 * first four after, were marked "more than usual". Counts of what the visitor wrote down
 * and nothing else: it says nothing about the cause. Null until there are two weeks on
 * each side, because one week against one week is a coin toss.
 */
export function aroundStart(log: SkinLogEntry[], startedAt: number): AroundStart | null {
  const start = weekStart(startedAt);
  const before = log.filter((row) => weekStart(row.ts) < start).slice(-4);
  const after = log.filter((row) => weekStart(row.ts) > start).slice(0, 4);
  if (before.length < 2 || after.length < 2) return null;
  const count = (rows: SkinLogEntry[], axis: Axis) => rows.filter((row) => row[axis] === 2).length;
  const pair = (axis: Axis) => ({ before: count(before, axis), after: count(after, axis) });
  return { before: before.length, after: after.length, more: { shine: pair("shine"), thirst: pair("thirst"), quick: pair("quick") } };
}

/** A weekly calendar entry, so the reminder lives in the visitor's own calendar and ARU
 *  needs neither an address nor a push permission. Floating local time, twelve weeks. */
export function weeklyReminderIcs(input: { title: string; url: string; now: number }): string {
  // Seven days on the calendar: 168 hours from a Sunday night can land on the Monday after.
  const today = new Date(input.now);
  const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${next.getFullYear()}${pad(next.getMonth() + 1)}${pad(next.getDate())}`;
  const stamp = new Date(input.now).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const text = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ARU//Weekly skin log//EN",
    "BEGIN:VEVENT",
    `UID:aru-weekly-${input.now}@aru`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${day}T210000`,
    `DTEND:${day}T210500`,
    "RRULE:FREQ=WEEKLY;COUNT=12",
    `SUMMARY:${text(input.title)}`,
    `DESCRIPTION:${text(input.url)}`,
    `URL:${input.url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT0M",
    `DESCRIPTION:${text(input.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
