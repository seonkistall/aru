import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cronAuthorized } from "@/lib/server/cron-auth";
import { cropRetentionDays, DAY_MS } from "@/lib/server/crop-retention";
import { deleteOldUsageRecords } from "@/lib/server/usage-retention";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The daily clean-up (Vercel Cron). It also deletes the usage records browsers sent that are
// past their date (lib/server/usage-retention.ts), first and on its own, so a problem with
// one half never holds back the other.
//
// The rest is the expiry of research crop IMAGES. /privacy states that
// research data a pilot participant agreed to is kept on the server for 180 days by
// default, and /api/sync writes that date into crop_samples.retention_until. For every
// crop past it that is not already deleted this removes the Storage object (the face
// image), then sets deleted_at, and exclude_reason = 'retention_expired' where no reason
// was set before; /api/sync reads those marks and never uploads the crop again.
//
// What it does NOT do: the crop_samples row itself stays, with its features, labels,
// participant/session ids and metadata, marked deleted. Whether /privacy's "research
// data" needs those columns cleared or the row deleted too is the owner's call
// (docs/AUTOPILOT.md, cycle 125). A row whose retention_until is empty (an older sync
// could write one) is judged by its capture time plus the same retention days.
//
// Gated like /api/reengage/run: without CRON_SECRET every request is refused, and
// without the Supabase admin client it is a no-op. A row is marked only after Storage
// answered its remove without an error, so a failed remove leaves the row for the next
// run. One run handles at most MAX_BATCHES * BATCH rows per pass and stops at the first
// error, which it logs.

const BATCH = 100;
const MAX_BATCHES = 10;
const EXCLUDE_REASON = "retention_expired";

type ExpiredRow = { id: string; bucket: string; object_path: string };
type Admin = NonNullable<Awaited<ReturnType<typeof getSupabaseAdmin>>>;

export async function GET(request: Request) {
  if (!cronAuthorized(request)) return Response.json({ ok: false, reason: "unauthorized" }, { status: 401 });

  const admin = await getSupabaseAdmin();
  if (!admin) return Response.json({ ok: true, expired: 0, usageDeleted: 0, reason: "not configured (no-op)" });

  const now = Date.now();
  const usage = await deleteOldUsageRecords(admin, now);
  const undatedCutoff = now - cropRetentionDays() * DAY_MS;
  const errors: string[] = [];
  let expired = 0;

  const passes = [
    // Rows with a retention date past now.
    () => admin.from("crop_samples").select("id, bucket, object_path").lte("retention_until", now).is("deleted_at", null).limit(BATCH),
    // Rows with no retention date, by capture time.
    () =>
      admin.from("crop_samples").select("id, bucket, object_path").is("retention_until", null).lte("ts", undatedCutoff).is("deleted_at", null).limit(BATCH),
  ];

  for (const select of passes) {
    for (let batch = 0; batch < MAX_BATCHES && !errors.length; batch += 1) {
      const { data, error } = await select();
      if (error) {
        errors.push(`lookup: ${error.message}`);
        break;
      }
      const rows = (data ?? []) as ExpiredRow[];
      if (!rows.length) break;
      const marked = await expireRows(admin, rows, now, errors);
      expired += marked;
      // Nothing marked and no error would select the same rows again: stop instead.
      if (rows.length < BATCH || !marked) break;
    }
    if (errors.length) break;
  }

  if (usage.error) errors.push(`funnel_events: ${usage.error}`);

  // Counts and Storage/PostgREST messages only: crop ids are random and carry nothing
  // about a person, but the log does not need them to show what the job did.
  console.info(`[crops/expire] expired=${expired} usageDeleted=${usage.deleted} errors=${errors.length}${errors.length ? ` ${errors.join(" | ")}` : ""}`);
  return Response.json({ ok: errors.length === 0, expired, usageDeleted: usage.deleted, errors });
}

async function expireRows(admin: Admin, rows: ExpiredRow[], now: number, errors: string[]) {
  const byBucket = new Map<string, ExpiredRow[]>();
  for (const row of rows) byBucket.set(row.bucket, [...(byBucket.get(row.bucket) ?? []), row]);

  let marked = 0;
  for (const [bucket, group] of byBucket) {
    const removed = await admin.storage.from(bucket).remove(group.map((row) => row.object_path));
    if (removed.error) {
      errors.push(`storage:${bucket}: ${removed.error.message}`);
      continue;
    }
    const ids = group.map((row) => row.id);
    // The reason first, and only where none was set: an operator's earlier exclusion
    // ("blurred", a participant's request) keeps its own reason.
    const reason = await admin.from("crop_samples").update({ exclude_reason: EXCLUDE_REASON }).in("id", ids).is("deleted_at", null).is("exclude_reason", null);
    if (reason.error) {
      errors.push(`crop_samples:${bucket}: ${reason.error.message}`);
      continue;
    }
    const deleted = await admin.from("crop_samples").update({ deleted_at: now }).in("id", ids).is("deleted_at", null).select("id");
    if (deleted.error) {
      errors.push(`crop_samples:${bucket}: ${deleted.error.message}`);
      continue;
    }
    marked += deleted.data?.length ?? 0;
  }
  return marked;
}
