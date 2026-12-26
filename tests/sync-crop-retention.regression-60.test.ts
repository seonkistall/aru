import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/sync uploaded research crops already past the retention /privacy states.
 *
 * /privacy says research data a pilot participant agreed to is kept on the server for
 * 180 days by default, and `uploadCropSamples` writes `retention_until` = capture time +
 * SUPABASE_CROP_RETENTION_DAYS (default 180). But nothing read that date: /ops re-sends
 * every crop the device still holds on each sync, the device keeps crops by count rather
 * than age, so a crop captured past its retention was uploaded again, face image
 * included. Found by the cycle 122 bug hunt (filed then because no crop could be that
 * old before 2026-12-27; fixed in cycle 123).
 *
 * Supabase is mocked, as in tests/sync-crop-retired.test.ts: nothing here talks to a
 * real project.
 */
const store = vi.hoisted(() => ({
  uploads: [] as string[],
  writes: [] as { table: string; rows: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase-admin", () => ({
  hasValidSyncToken: () => true,
  isSupabaseSyncConfigured: () => true,
  getSupabaseAdmin: async () => ({
    from: (table: string) => ({
      upsert: async (rows: Record<string, unknown>) => {
        store.writes.push({ table, rows });
        return { error: null };
      },
      select: () => ({ in: async () => ({ data: [], error: null }) }),
    }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          store.uploads.push(path);
          return { error: null };
        },
      }),
    },
  }),
}));

const { POST: syncPost } = await import("@/app/api/sync/route");

const IMAGE = "data:image/jpeg;base64,/9j/4AAQSkY=";
const DAY_MS = 24 * 60 * 60 * 1000;

function syncRequest(crops: { id: string; ts: number; image?: string }[]) {
  const payload = {
    schemaVersion: "2026-07-04.sync.v2",
    clientGeneratedAt: 1,
    source: "ops-local",
    labels: [],
    pilotNotes: [],
    consentEvents: [{ id: "c1", kind: "learning_crop", granted: true, version: "v1", text: "t", ts: 1 }],
    cropSamples: crops.map(({ id, ts, image }) => ({ id, image: image ?? IMAGE, ts, features: {}, labels: {}, source: "pilot" })),
  };
  return new Request("http://localhost/api/sync", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.2.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ dryRun: false, payload }),
  });
}

const cropIds = () => store.writes.filter((write) => write.table === "crop_samples").map((write) => write.rows.id);

beforeEach(() => {
  store.uploads = [];
  store.writes = [];
  process.env.SUPABASE_CROP_BUCKET = "crops";
  delete process.env.SUPABASE_CROP_RETENTION_DAYS;
});

afterEach(() => {
  delete process.env.SUPABASE_CROP_RETENTION_DAYS;
});

describe("a crop past its retention period", () => {
  it("is neither uploaded nor written under the default 180 days, while a recent one is", async () => {
    const now = Date.now();
    const body = await (await syncPost(syncRequest([
      { id: "expired", ts: now - 181 * DAY_MS },
      { id: "recent", ts: now - 179 * DAY_MS },
    ]))).json();

    expect(body.counts.cropUploads).toBe(1);
    expect(body.warnings).toContain("Skipping crop expired: past its retention period.");
    expect(store.uploads).toHaveLength(1);
    expect(store.uploads[0]).toMatch(/\/recent\.jpg$/);
    expect(cropIds()).toEqual(["recent"]);
  });

  it("follows SUPABASE_CROP_RETENTION_DAYS when it is set", async () => {
    process.env.SUPABASE_CROP_RETENTION_DAYS = "30";
    const now = Date.now();
    const body = await (await syncPost(syncRequest([
      { id: "old", ts: now - 31 * DAY_MS },
      { id: "fresh", ts: now - 29 * DAY_MS },
    ]))).json();

    expect(body.counts.cropUploads).toBe(1);
    expect(body.warnings).toContain("Skipping crop old: past its retention period.");
    expect(cropIds()).toEqual(["fresh"]);
  });

  it.each([
    ["not a number", "abc"],
    ["blank", " "],
    ["so large the date overflows", "1e308"],
  ])("falls back to 180 days when SUPABASE_CROP_RETENTION_DAYS is %s", async (_label, value) => {
    process.env.SUPABASE_CROP_RETENTION_DAYS = value;
    const now = Date.now();
    const body = await (await syncPost(syncRequest([
      { id: "expired", ts: now - 181 * DAY_MS },
      { id: "recent", ts: now - 179 * DAY_MS },
    ]))).json();

    expect(cropIds()).toEqual(["recent"]);
    expect(body.warnings).toContain("Skipping crop expired: past its retention period.");
    const [write] = store.writes.filter((entry) => entry.table === "crop_samples");
    expect(write.rows.retention_until).toBe(now - 179 * DAY_MS + 180 * DAY_MS);
  });

  it("says in a dry run how many crops the upload will skip as past retention", async () => {
    const now = Date.now();
    const request = syncRequest([
      { id: "expired", ts: now - 181 * DAY_MS },
      { id: "recent", ts: now - 1 * DAY_MS },
      // Old too, but the upload skips it for its image first: not counted as retention.
      { id: "expired-bad-image", ts: now - 181 * DAY_MS, image: "data:text/plain;base64,AA==" },
    ]);
    const dry = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: (await request.text()).replace('"dryRun":false', '"dryRun":true'),
    });
    const body = await (await syncPost(dry)).json();

    expect(body.dryRun).toBe(true);
    expect(body.warnings).toContain("1 crop samples are past their retention period and will be skipped.");
    expect(store.uploads).toEqual([]);
  });

  it("still writes retention_until for a crop it keeps", async () => {
    const ts = Date.now() - 10 * DAY_MS;
    await syncPost(syncRequest([{ id: "kept", ts }]));

    const [write] = store.writes.filter((entry) => entry.table === "crop_samples");
    expect(write.rows.retention_until).toBe(ts + 180 * DAY_MS);
  });
});
