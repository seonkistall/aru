import { USAGE_RETENTION_DAYS } from "@/lib/funnel-contract";
import { DAY_MS } from "@/lib/server/crop-retention";
import type { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { SyncSource } from "@/lib/sync-payload";

type Admin = NonNullable<Awaited<ReturnType<typeof getSupabaseAdmin>>>;
const CONSUMER_ROWS: SyncSource = "public-funnel";

/**
 * Deletes the usage records browsers sent that arrived more than USAGE_RETENTION_DAYS ago.
 *
 * By `receivedAt`, the server's own clock: `ts` is whatever the visitor's device said. Rows an
 * operator uploaded from their own device (`ops-local`) are not consumer records and stay.
 * `->` and not `->>`, so jsonb compares the two as numbers.
 */
export async function deleteOldUsageRecords(admin: Admin, now: number): Promise<{ deleted: number; error: string | null }> {
  const { error, count, status } = await admin
    .from("funnel_events")
    .delete({ count: "exact" })
    .eq("metadata->>source", CONSUMER_ROWS)
    .lte("metadata->receivedAt", now - USAGE_RETENTION_DAYS * DAY_MS);
  // An empty answer from the gateway comes back as an error with no message, or as no error at
  // all. The query asks for a count, so an answer without one did not come from the database.
  if (error || count === null) return { deleted: 0, error: error?.message || `no count, status ${status}` };
  return { deleted: count, error: null };
}
