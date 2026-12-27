/**
 * How long the server keeps a research crop, in days from its capture time:
 * SUPABASE_CROP_RETENTION_DAYS, default 180 (the period /privacy states). One reading for
 * /api/sync, which writes crop_samples.retention_until and skips a crop past it, and for
 * /api/crops/expire, which falls back to it for a row whose retention_until is empty.
 *
 * An unset or blank value is the default, and so is one that is not a finite number (a
 * typo, "Infinity"): either used to give NaN in /api/sync, which wrote retention_until as
 * null. A value below one day is held at one day.
 */
export const CROP_RETENTION_DEFAULT_DAYS = 180;
export const DAY_MS = 24 * 60 * 60 * 1000;

export function cropRetentionDays(env: Record<string, string | undefined> = process.env) {
  const raw = (env.SUPABASE_CROP_RETENTION_DAYS ?? "").trim();
  const parsed = raw ? Number(raw) : CROP_RETENTION_DEFAULT_DAYS;
  return Number.isFinite(parsed) ? Math.max(1, parsed) : CROP_RETENTION_DEFAULT_DAYS;
}

/** The retention date for a crop captured at `ts`; one that overflows falls back to the default. */
export function cropRetentionUntil(ts: number, env: Record<string, string | undefined> = process.env) {
  const until = ts + cropRetentionDays(env) * DAY_MS;
  return Number.isFinite(until) ? until : ts + CROP_RETENTION_DEFAULT_DAYS * DAY_MS;
}
