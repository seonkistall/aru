import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USAGE_RETENTION_DAYS } from "@/lib/funnel-contract";

/**
 * /api/crops/expire: the daily job that removes research crop images past the 180-day
 * server retention /privacy states. /api/sync writes crop_samples.retention_until and,
 * since cycle 123, stops uploading a crop past it; nothing removed what the server
 * already held. Cycle 122 filed that no crop could be 180 days old before 2026-12-27.
 *
 * Supabase is faked at the query-builder level, as in tests/reengage-double-send.test.ts,
 * because what matters is WHICH ROWS the job selects and marks: the fake applies each
 * filter the way Postgres would (a comparison against NULL is not true), answers only for
 * the crop_samples table and returns only the selected columns, as PostgREST does.
 * Nothing here talks to a real project.
 *
 * The same job deletes the usage records browsers sent once they are 50 days old. Those
 * live in a second fake table with its own error switch, so each half can fail alone.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

type Row = {
  id: string;
  bucket: string;
  object_path: string;
  retention_until: number | null;
  ts: number;
  deleted_at: number | null;
  exclude_reason: string | null;
};
type Filter = { op: "lte" | "is" | "in"; column: string; value: unknown };
type UsageRow = { id: string; ts: number; metadata: { source?: string; receivedAt?: number } };

const db = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  removed: [] as { bucket: string; paths: string[] }[],
  removeErrorBucket: null as null | string,
  updateError: null as null | { message: string },
  selectError: null as null | { message: string },
  tables: [] as string[],
  configured: true,
  usage: [] as UsageRow[],
  usageError: null as null | { message: string },
  /** The whole answer to the usage deletion, for the ones supabase-js makes up itself. */
  usageReply: null as null | { error: null | { message: string }; count: number | null; status: number },
}));

/** `delete().eq(...).lte(...)` on funnel_events. PostgREST's `->>` gives text and `->` jsonb,
 *  and Postgres compares jsonb numbers as numbers; a missing key is NULL and matches nothing. */
function usageBuilder() {
  const tests: ((row: UsageRow) => boolean)[] = [];
  let counted = false;
  const read = (row: UsageRow, column: string) => {
    const [, arrow, key] = /^metadata(->>?)(\w+)$/.exec(column) ?? [];
    if (!arrow) throw new Error(`no column ${column}`);
    const value = (row.metadata as Record<string, unknown>)[key];
    return value === undefined ? null : arrow === "->>" ? String(value) : value;
  };
  const b = {
    delete: (options?: { count?: string }) => ((counted = options?.count === "exact"), b),
    eq: (column: string, value: unknown) => {
      if (!column.includes("->>")) throw new Error("text compared with jsonb"); // PostgREST refuses it
      tests.push((row) => read(row, column) === value);
      return b;
    },
    lte: (column: string, value: number) => {
      tests.push((row) => {
        const actual = read(row, column);
        if (typeof actual === "string") throw new Error("compared as text");
        return actual !== null && (actual as number) <= value;
      });
      return b;
    },
    then: (resolve: (value: unknown) => unknown) => {
      if (db.usageReply) return Promise.resolve({ data: null, ...db.usageReply }).then(resolve);
      if (db.usageError) return Promise.resolve({ data: null, error: db.usageError, count: null }).then(resolve);
      if (!tests.length) throw new Error("a delete with no filter");
      const gone = db.usage.filter((row) => tests.every((test) => test(row)));
      db.usage = db.usage.filter((row) => !gone.includes(row));
      return Promise.resolve({ data: null, error: null, count: counted ? gone.length : null }).then(resolve);
    },
  };
  return b;
}

function matches(row: Record<string, unknown>, filter: Filter) {
  if (!(filter.column in row)) throw new Error(`no column ${filter.column}`);
  const actual = row[filter.column];
  if (filter.op === "is") return filter.value === null ? actual === null : actual === filter.value;
  if (filter.op === "in") return (filter.value as unknown[]).includes(actual);
  if (actual === null) return false;
  return (actual as number) <= (filter.value as number);
}

function builder() {
  const filters: Filter[] = [];
  let mode: "select" | "update" = "select";
  let columns: string[] = [];
  let patch: Record<string, unknown> = {};
  let returning: string[] | null = null;
  let limit = Infinity;
  const pick = (row: Record<string, unknown>, keep: string[]) => Object.fromEntries(keep.map((name) => [name, row[name]]));
  const b = {
    select: (list: string) => {
      const keep = list.split(",").map((name) => name.trim());
      if (mode === "update") returning = keep;
      else columns = keep;
      return b;
    },
    update: (value: Record<string, unknown>) => {
      mode = "update";
      patch = value;
      return b;
    },
    lte: (column: string, value: unknown) => (filters.push({ op: "lte", column, value }), b),
    is: (column: string, value: unknown) => (filters.push({ op: "is", column, value }), b),
    in: (column: string, value: unknown[]) => (filters.push({ op: "in", column, value }), b),
    limit: (n: number) => ((limit = n), b),
    then: (resolve: (value: unknown) => unknown) => {
      if (mode === "update") {
        if (db.updateError) return Promise.resolve({ data: null, error: db.updateError }).then(resolve);
        const hit = db.rows.filter((row) => filters.every((filter) => matches(row, filter)));
        for (const row of hit) Object.assign(row, patch);
        return Promise.resolve({ data: returning ? hit.map((row) => pick(row, returning!)) : null, error: null }).then(resolve);
      }
      if (db.selectError) return Promise.resolve({ data: null, error: db.selectError }).then(resolve);
      const hit = db.rows.filter((row) => filters.every((filter) => matches(row, filter)));
      return Promise.resolve({ data: hit.slice(0, limit).map((row) => pick(row, columns)), error: null }).then(resolve);
    },
  };
  return b;
}

vi.mock("@/lib/supabase-admin", () => ({
  getSupabaseAdmin: async () =>
    db.configured
      ? {
          from: (table: string) => {
            db.tables.push(table);
            if (table === "funnel_events") return usageBuilder();
            if (table !== "crop_samples") throw new Error(`unexpected table ${table}`);
            return builder();
          },
          storage: {
            from: (bucket: string) => ({
              remove: async (paths: string[]) => {
                if (db.removeErrorBucket === bucket) return { data: null, error: { message: "storage down" } };
                db.removed.push({ bucket, paths });
                return { data: paths.map((name) => ({ name })), error: null };
              },
            }),
          },
        }
      : null,
}));

const { GET } = await import("@/app/api/crops/expire/route");

function request(secret = "s3cret") {
  return new Request("https://aru.test/api/crops/expire", { headers: { authorization: `Bearer ${secret}` } });
}

function crop(id: string, retentionUntil: number | null, extra: Partial<Row> = {}): Row {
  return {
    id,
    bucket: "crops",
    object_path: `pilot-crops/2026-06-30/${id}.jpg`,
    retention_until: retentionUntil,
    ts: Date.now() - 200 * DAY_MS,
    deleted_at: null,
    exclude_reason: null,
    ...extra,
  };
}

const byId = (id: string) => db.rows.find((row) => row.id === id) as Row;

beforeEach(() => {
  db.rows = [];
  db.removed = [];
  db.removeErrorBucket = null;
  db.updateError = null;
  db.selectError = null;
  db.tables = [];
  db.configured = true;
  db.usage = [];
  db.usageError = null;
  db.usageReply = null;
  process.env.CRON_SECRET = "s3cret";
  delete process.env.SUPABASE_CROP_RETENTION_DAYS;
});

describe("/api/crops/expire", () => {
  it("refuses a request without the cron secret and touches nothing", async () => {
    db.rows = [crop("old", Date.now() - DAY_MS)];
    const response = await GET(request("wrong"));
    expect(response.status).toBe(401);
    expect(db.removed).toEqual([]);
    expect(byId("old").deleted_at).toBeNull();
  });

  it("is a no-op when Supabase is not configured", async () => {
    db.configured = false;
    const body = await (await GET(request())).json();
    expect(body).toMatchObject({ ok: true, expired: 0, usageDeleted: 0 });
  });

  it("removes the image and marks the row for every crop past its retention, and only those", async () => {
    const now = Date.now();
    db.rows = [
      crop("expired", now - DAY_MS),
      crop("fresh", now + 30 * DAY_MS),
      crop("already-deleted", now - 2 * DAY_MS, { deleted_at: now - DAY_MS, exclude_reason: "participant request" }),
      crop("other-bucket", now - DAY_MS, { bucket: "crops-eu" }),
    ];
    const body = await (await GET(request())).json();

    expect(body).toEqual({ ok: true, expired: 2, usageDeleted: 0, errors: [] });
    expect(new Set(db.tables)).toEqual(new Set(["funnel_events", "crop_samples"]));
    expect(db.removed).toEqual([
      { bucket: "crops", paths: ["pilot-crops/2026-06-30/expired.jpg"] },
      { bucket: "crops-eu", paths: ["pilot-crops/2026-06-30/other-bucket.jpg"] },
    ]);
    expect(byId("expired")).toMatchObject({ exclude_reason: "retention_expired" });
    expect(byId("expired").deleted_at).toEqual(expect.any(Number));
    expect(byId("other-bucket").exclude_reason).toBe("retention_expired");
    expect(byId("fresh").deleted_at).toBeNull();
    // An earlier deletion keeps its own time and reason.
    expect(byId("already-deleted")).toMatchObject({ deleted_at: now - DAY_MS, exclude_reason: "participant request" });
  });

  it("keeps the reason an operator set on an excluded row, while removing its image once it is past retention", async () => {
    db.rows = [crop("blurred", Date.now() - DAY_MS, { exclude_reason: "blurred" })];
    const body = await (await GET(request())).json();

    expect(body.expired).toBe(1);
    expect(db.removed).toHaveLength(1);
    expect(byId("blurred").exclude_reason).toBe("blurred");
    expect(byId("blurred").deleted_at).toEqual(expect.any(Number));
  });

  it("judges a row with no retention date by its capture time and the retention days", async () => {
    const now = Date.now();
    db.rows = [crop("undated-old", null, { ts: now - 181 * DAY_MS }), crop("undated-recent", null, { ts: now - 179 * DAY_MS })];
    const body = await (await GET(request())).json();
    expect(body.expired).toBe(1);
    expect(byId("undated-old").deleted_at).toEqual(expect.any(Number));
    expect(byId("undated-recent").deleted_at).toBeNull();

    process.env.SUPABASE_CROP_RETENTION_DAYS = "30";
    await GET(request());
    expect(byId("undated-recent").deleted_at).toEqual(expect.any(Number));
  });

  it("leaves rows unmarked in a bucket whose remove failed, so the next run retries them", async () => {
    const now = Date.now();
    db.rows = [crop("a", now - DAY_MS), crop("b", now - DAY_MS, { bucket: "crops-eu" })];
    db.removeErrorBucket = "crops";
    const body = await (await GET(request())).json();

    expect(body.ok).toBe(false);
    expect(body.errors).toEqual(["storage:crops: storage down"]);
    expect(byId("a").deleted_at).toBeNull();
    expect(byId("b").deleted_at).toEqual(expect.any(Number));
    expect(body.expired).toBe(1);
  });

  it("reports a failed update and counts nothing as expired", async () => {
    db.rows = [crop("expired", Date.now() - DAY_MS)];
    db.updateError = { message: "write refused" };
    const body = await (await GET(request())).json();
    expect(body).toEqual({ ok: false, expired: 0, usageDeleted: 0, errors: ["crop_samples:crops: write refused"] });
    expect(byId("expired").deleted_at).toBeNull();
  });

  it("works through more rows than one batch, stops at the per-run cap, and reports a failed lookup", async () => {
    const now = Date.now();
    db.rows = Array.from({ length: 1001 }, (_, i) => crop(`c${i}`, now - DAY_MS));
    const body = await (await GET(request())).json();
    expect(body).toEqual({ ok: true, expired: 1000, usageDeleted: 0, errors: [] });
    expect(db.removed.every((call) => call.paths.length === 100)).toBe(true);

    const next = await (await GET(request())).json();
    expect(next.expired).toBe(1);

    db.selectError = { message: "boom" };
    const failed = await (await GET(request())).json();
    expect(failed).toEqual({ ok: false, expired: 0, usageDeleted: 0, errors: ["lookup: boom"] });
  });
});

describe("the usage records browsers sent", () => {
  const usage = (id: string, daysAgo: number, source: string | undefined = "public-funnel"): UsageRow => ({
    id,
    ts: Date.now(),
    metadata: { ...(source ? { source } : {}), receivedAt: Date.now() - daysAgo * DAY_MS },
  });
  const left = () => db.usage.map((row) => row.id);

  it("are deleted 50 days after they arrived, and nothing else in the table is", async () => {
    db.usage = [
      usage("just-arrived", 0),
      usage("day-49", 49),
      usage("day-50", 50),
      usage("day-300", 300),
      // An operator's own upload: not a consumer record, and not what /privacy talks about.
      usage("operator", 300, "ops-local"),
      { id: "no-arrival-time", ts: 1, metadata: { source: "public-funnel" } },
      { id: "unmarked", ts: 1, metadata: {} },
    ];
    const body = await (await GET(request())).json();
    expect(USAGE_RETENTION_DAYS).toBe(50);
    expect(body).toEqual({ ok: true, expired: 0, usageDeleted: 2, errors: [] });
    expect(left()).toEqual(["just-arrived", "day-49", "operator", "no-arrival-time", "unmarked"]);
  });

  it("are deleted even when the crop half fails", async () => {
    db.usage = [usage("old", 51)];
    db.selectError = { message: "boom" };
    expect(await (await GET(request())).json()).toEqual({ ok: false, expired: 0, usageDeleted: 1, errors: ["lookup: boom"] });
    expect(left()).toEqual([]);
  });

  it("do not hold the crops back when their own deletion fails, and the failure is reported", async () => {
    db.usage = [usage("old", 51)];
    db.usageError = { message: "refused" };
    db.rows = [crop("expired", Date.now() - DAY_MS)];
    expect(await (await GET(request())).json()).toEqual({ ok: false, expired: 1, usageDeleted: 0, errors: ["funnel_events: refused"] });
    expect(byId("expired").deleted_at).toEqual(expect.any(Number));
  });

  // The deletion is only as good as its schedule: /privacy says it runs once a day.
  it("have a job that runs every day", () => {
    const { crons } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(crons.find((cron) => cron.path === "/api/crops/expire")?.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
  });

  // What supabase-js makes of an answer that is not its own JSON: a 503 with an empty body is
  // an error with an empty message, and a 404 with an empty body is no error and no count.
  it("does not call an empty answer from the gateway a success", async () => {
    for (const reply of [{ error: { message: "" }, count: null, status: 503 }, { error: null, count: null, status: 204 }]) {
      db.usage = [usage("old", 51)];
      db.usageReply = reply;
      expect(await (await GET(request())).json()).toEqual({ ok: false, expired: 0, usageDeleted: 0, errors: [`funnel_events: no count, status ${reply.status}`] });
    }
  });

  it("are not touched by a request without the cron secret", async () => {
    db.usage = [usage("old", 51)];
    await GET(request("wrong"));
    expect(left()).toEqual(["old"]);
  });
});
