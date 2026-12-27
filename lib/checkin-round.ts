import type { Checkin, ProductUse } from "./store";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Which check-in a use is due for, from the time that has really passed. 0 = not yet. */
export function checkinRound(startedAt: number, now: number): 0 | 2 | 4 {
  const weeks = (now - startedAt) / WEEK_MS;
  return weeks >= 4 ? 4 : weeks >= 2 ? 2 : 0;
}

/**
 * Whether that round is already answered. Per round, so a week-2 answer does not hide the
 * week-4 one. Per use as well: a row carries the SKU and not the use it was about, and a
 * check-in is only saved once its use is two weeks old, so one recorded before this use
 * started belongs to an earlier one.
 */
export function checkinAnswered(checkins: Checkin[], use: Pick<ProductUse, "sku_id" | "ts">, now: number): boolean {
  const round = checkinRound(use.ts, now);
  return checkins.some((row) => row.sku_id === use.sku_id && row.week === round && row.ts >= use.ts);
}
