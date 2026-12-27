import { MEASUREMENT_FACTS, type MeasurementFacts } from "./measurement-facts";

/**
 * Whether usage records may leave a browser, decided in one place for the sender, the
 * server that stores them and the page that explains it.
 *
 * Two things have to be true: the owner set NEXT_PUBLIC_FUNNEL_FLUSH=on, and every fact the
 * notice states is filled in. Then the dates in the notice decide the rest: from noticeDate
 * the advance notice is up, from effectiveDate records are sent. Nothing here touches the
 * browser or the network, so the route handler can import it.
 */

/** Days between the advance notice and the first record sent. */
export const NOTICE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MeasurementPhase = "off" | "announced" | "on";
export type MeasurementNotice = Omit<MeasurementFacts, "noticeDate" | "effectiveDate"> & {
  noticeAt: number;
  /** Midnight in Korea. Records made before this are never stored. */
  startsAt: number;
};

/** Midnight in Korea at the start of that day, or null for anything that is not a real date. */
function koreanDay(value: string | null): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const at = Date.parse(`${value}T00:00:00+09:00`);
  // Date.parse rolls 30 February over into March.
  return Number.isFinite(at) && new Date(at + 9 * 60 * 60 * 1000).toISOString().startsWith(value) ? at : null;
}

/** The facts still missing, by name. Dates that do not leave NOTICE_DAYS between them count. */
export function missingFacts(): string[] {
  const missing = Object.entries(MEASUREMENT_FACTS)
    .filter(([, value]) => value === null || (typeof value !== "number" && value.length === 0))
    .map(([name]) => name);
  const noticeAt = koreanDay(MEASUREMENT_FACTS.noticeDate);
  const startsAt = koreanDay(MEASUREMENT_FACTS.effectiveDate);
  if (noticeAt === null && !missing.includes("noticeDate")) missing.push("noticeDate");
  if ((startsAt === null || (noticeAt !== null && startsAt < noticeAt + NOTICE_DAYS * DAY_MS)) && !missing.includes("effectiveDate")) missing.push("effectiveDate");
  return missing;
}

/**
 * The literal `process.env.NEXT_PUBLIC_FUNNEL_FLUSH` is load-bearing and must not be
 * rewritten as `process.env[NAME]`. Next inlines public env through webpack's DefinePlugin,
 * keyed on that exact expression (`getNextPublicEnvironmentVariables` in
 * `next/dist/lib/static-env.js` builds the key as `` `process.env.${key}` ``), so the dynamic
 * form reads `undefined` in every browser. An exact "on", so that a stray "true" or "1"
 * cannot open the way out. tests/funnel-flush.test.ts pins both.
 */
export function measurementSwitchedOn(): boolean {
  return process.env.NEXT_PUBLIC_FUNNEL_FLUSH === "on";
}

/** What the notice says, or null while there is nothing to announce. Does not depend on the
 *  time, so the page can render it on the server. */
export function measurementNotice(): MeasurementNotice | null {
  if (!measurementSwitchedOn() || missingFacts().length) return null;
  const { noticeDate, effectiveDate, ...rest } = MEASUREMENT_FACTS as MeasurementFacts;
  return { ...rest, noticeAt: koreanDay(noticeDate)!, startsAt: koreanDay(effectiveDate)! };
}

/**
 * When sending starts in this browser: once the effective date has begun in Korea and where
 * the visitor is. West of Korea it is still the day before at Korean midnight, and /privacy
 * says that only records made from that date on are sent. For browsers only: the server runs
 * in UTC and goes by `startsAt`.
 */
export function startsHere(notice: MeasurementNotice): number {
  return Math.max(notice.startsAt, Date.parse(`${MEASUREMENT_FACTS.effectiveDate}T00:00:00`));
}

/** What this browser should say and do. */
export function measurementPhase(now = Date.now()): MeasurementPhase {
  const notice = measurementNotice();
  if (!notice || now < notice.noticeAt) return "off";
  return now < startsHere(notice) ? "announced" : "on";
}

/** Whether the server may be holding records browsers sent. Still true when the switch is
 *  taken away again, because the rows stay until the daily deletion reaches them. */
export function usageRecordsHeld(now = Date.now()): boolean {
  return missingFacts().length === 0 && now >= koreanDay(MEASUREMENT_FACTS.effectiveDate)!;
}
