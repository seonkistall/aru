import { getSupabaseAdmin, hasValidSyncToken } from "@/lib/supabase-admin";
import { cronConfigured } from "@/lib/server/cron-auth";
import { createRateLimiter, readBoundedJson, requestClientKey, RequestGuardError } from "@/lib/server/request-guard";
import {
  FUNNEL_INGEST_MAX_EVENTS,
  FUNNEL_INGEST_SCHEMA_VERSIONS,
  FUNNEL_NOT_MEASURING,
  redactFunnelEvent,
  type SentFunnelEvent,
} from "@/lib/funnel-contract";
import {
  aggregateFunnelSource,
  aggregateSourceOrder,
  FUNNEL_AGGREGATE_COLUMNS,
  FUNNEL_AGGREGATE_ROW_CAP,
  FUNNEL_AGGREGATE_SOURCE_COLUMN,
  unattributedRowCount,
  weekFourWindow,
  type FunnelAggregate,
  type FunnelAggregateRawRow,
  type FunnelSourceAggregate,
  type WeekFourRate,
} from "@/lib/funnel-aggregate";
import { measurementNotice } from "@/lib/measurement";
import type { SyncSource } from "@/lib/sync-payload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public funnel ingest. The first unauthenticated write surface ARU has.
 *
 * `lib/funnel-flush.ts` needs somewhere to post and cannot hold `SUPABASE_SYNC_TOKEN`,
 * so `/api/sync` refuses it 401. This route is the answer, and it is deliberately not
 * "`/api/sync` without the token check": everything that route can trust because a
 * caller proved it holds a secret, this route has to establish for itself.
 *
 * What an attacker can do with an endpoint like this, and the answer in each case —
 * every row has a test in `tests/funnel-ingest.test.ts`:
 *
 * | they send | this route |
 * |---|---|
 * | 10 MB of JSON | 413 on `content-length`, and again on real bytes, at 32 KB |
 * | 10,000 requests | 429 from its own limiter bucket, before the body is read |
 * | 10,000 events in one body | 400 on the count, before anything iterates them |
 * | a kind that does not exist | dropped by `redactFunnelEvent`; never reaches SQL |
 * | a prop key that is free text | dropped; only `FUNNEL_PROP_KEYS[kind]` survives |
 * | a 10 KB prop value | truncated to 40 characters |
 * | a `GyeolSyncPayload` with crops | 400 — there is no field here but `events` |
 * | `metadata.source: "ops-local"` | ignored; the marker is a constant below |
 * | an id that already exists | ignored; an existing row is never modified |
 * | a timestamp in 1970 or 2091 | dropped, so range queries stay usable |
 * | a request from another origin | 403 |
 * | a visitor number | left out by `redactFunnelEvent`; the column gets a constant |
 * | a record from before the effective date | dropped; the notice says none is kept |
 * | anything while measurement is off | 409, before the body is read; the browser drops it |
 * | anything while `CRON_SECRET` is missing | 503; the browser keeps it |
 *
 * Off is the state it ships in: `NEXT_PUBLIC_FUNNEL_FLUSH` is unset and the facts the notice
 * needs are blank (`lib/measurement.ts`). The transport existing is not permission to switch
 * it on — §5 of `docs/funnel-flush-design.md` leaves the PIPA basis to the owner.
 */

/**
 * 32 KB, against `/api/sync`'s 5 MB. That route carries base64 face crops; this one
 * carries at most 100 events of six short scalar fields, so the cap can be two orders
 * of magnitude tighter and a caller who needs more is not a browser.
 */
const MAX_INGEST_BYTES = 32 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * Twenty a minute per client key. A real browser flushes on mount and on
 * `visibilitychange` to hidden; twenty is generous for a visitor tabbing in and out
 * and nowhere near enough to fill a table.
 *
 * Unlike `/api/sync`, which rate-limits *after* the token check so a spoofed
 * forwarding header cannot consume buckets, this limiter has to run first: there is
 * no auth here for it to run after, so it is the outermost defence rather than a
 * second one. The cost is that a caller rotating `x-forwarded-for` gets a fresh
 * bucket each time — which is why `maxKeys` bounds the map, `MAX_INGEST_BYTES`
 * bounds each request, and the marker below keeps these rows separable from the
 * operator's own.
 */
const RATE_LIMIT_MAX = 20;
const ingestLimit = createRateLimiter({ max: RATE_LIMIT_MAX, windowMs: RATE_LIMIT_WINDOW_MS, maxKeys: 20_000 });

/** Chosen here, never read from the body, so no caller can pass its rows off as an operator sync. */
const INGEST_SOURCE: SyncSource = "public-funnel";

/** `funnel_events.visitor_id` is `not null`, and /privacy says the visitor number stays in the browser. */
const VISITOR_NOT_COLLECTED = "not-collected";

type IngestBody = { schemaVersion?: unknown; events?: unknown };

/**
 * Ingest status, plus — behind the sync token only — the aggregate read of
 * `funnel_events`.
 *
 * Same shape `/api/sync`'s GET uses for `commerceOverrides`: `hasValidSyncToken`, and
 * the field is simply absent when the token is missing or wrong. No new auth mechanism
 * and no new secret; `/ops` already collects this token and already sends it on a GET.
 *
 * It lives here rather than on `/api/sync` because this route owns the table and the
 * source vocabulary, and because `/api/sync`'s GET is a pure env-status handler that
 * `/ops` re-fetches whenever the token field changes — a database query behind that is
 * a query per edit of a password field.
 *
 * The token check runs BEFORE the query, so an unauthenticated caller costs this route
 * exactly what it cost before: no database work, no new surface to rate-limit.
 */
export async function GET(request: Request) {
  return Response.json({
    maxBytes: MAX_INGEST_BYTES,
    maxEvents: FUNNEL_INGEST_MAX_EVENTS,
    schemaVersions: FUNNEL_INGEST_SCHEMA_VERSIONS,
    rateLimit: { windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_MAX },
    ...(hasValidSyncToken(request) ? { aggregate: await readFunnelAggregate() } : {}),
  });
}

/**
 * Counts per source, never a total and never a row.
 *
 * One query per source, filtered on `metadata->>source` so `funnel_events_source_ts_idx`
 * carries it, plus one head count of the whole table so rows carrying neither marker
 * can be reported instead of vanishing. `{ count: "exact" }` returns how many rows
 * MATCHED regardless of `limit`, which is what lets truncation be stated rather than
 * guessed at.
 *
 * Ordered by `ts` descending: when the cap bites, the window kept is the most recent
 * one, which is the window an operator is asking about.
 */
async function readFunnelAggregate(): Promise<FunnelAggregate> {
  const supabase = await getSupabaseAdmin();
  // The normal state in this repository today, and the reason the screen has an
  // explicit "not configured" line: an empty panel would read as "nobody used it".
  if (!supabase) return { available: false, reason: "not-configured" };

  try {
    const table = await supabase.from("funnel_events").select("id", { count: "exact", head: true });
    if (table.error) return { available: false, reason: "query-failed" };

    const sources: FunnelSourceAggregate[] = [];
    for (const source of aggregateSourceOrder()) {
      const { data, error, count } = await supabase
        .from("funnel_events")
        // Only `kind, session_id, ts`. No `visitor_id`, no `props` — see
        // FUNNEL_AGGREGATE_COLUMNS for why that is the load-bearing part.
        .select(FUNNEL_AGGREGATE_COLUMNS, { count: "exact" })
        .eq(FUNNEL_AGGREGATE_SOURCE_COLUMN, source)
        .order("ts", { ascending: false })
        .limit(FUNNEL_AGGREGATE_ROW_CAP);
      if (error) return { available: false, reason: "query-failed" };
      const rows = (data ?? []) as FunnelAggregateRawRow[];
      sources.push(aggregateFunnelSource(source, rows, count ?? rows.length));
    }

    return {
      available: true,
      readAt: Date.now(),
      rowCap: FUNNEL_AGGREGATE_ROW_CAP,
      tableRows: table.count ?? 0,
      unattributedRows: unattributedRowCount(table.count ?? 0, sources),
      weekFour: await readWeekFour(supabase),
      sources,
    };
  } catch {
    // A client that throws rather than returning `{ error }` must not take the status
    // handler down with it: the ingest fields above are what the flush itself reads.
    return { available: false, reason: "query-failed" };
  }
}

/**
 * Two counts and no rows: browsers that logged their first week, and browsers that logged
 * their fourth, over the same groups of first weeks. `props` is only ever filtered on, so
 * this read still brings back nothing about a single browser. `null` when either count
 * failed, or when measurement is off and there is no start date to count from.
 */
async function readWeekFour(supabase: NonNullable<Awaited<ReturnType<typeof getSupabaseAdmin>>>): Promise<WeekFourRate | null> {
  const notice = measurementNotice();
  if (!notice) return null;
  const { from, to, shift, readyAt } = weekFourWindow(Date.now(), notice.startsAt);
  if (to <= from) return { from, to, readyAt, first: 0, fourth: 0 };
  const logged = async (week: number, start: number, end: number) => {
    const { error, count } = await supabase
      .from("funnel_events")
      .select("id", { count: "exact", head: true })
      .eq(FUNNEL_AGGREGATE_SOURCE_COLUMN, INGEST_SOURCE)
      .eq("kind", "log_saved")
      // `->` and not `->>`: jsonb compares as a number, text would not.
      .eq("props->week", week)
      .gte("ts", start)
      .lt("ts", end);
    return error ? null : (count ?? 0);
  };
  const [first, fourth] = await Promise.all([logged(1, from, to), logged(4, from + shift, to + shift)]);
  return first === null || fourth === null ? null : { from, to, readyAt, first, fourth };
}

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") || "0");
  if (declared > MAX_INGEST_BYTES) {
    return refuse(413, `Body is too large. Limit is ${MAX_INGEST_BYTES} bytes.`);
  }

  if (!originAllowed(request)) return refuse(403, "Origin is not allowed.");

  const notice = measurementNotice();
  if (!notice || Date.now() < notice.startsAt) return refuse(FUNNEL_NOT_MEASURING, "Measurement is off.");
  // The notice says records are deleted within 60 days, and the job that does it refuses to
  // run without this secret. Nothing is stored that nothing would delete.
  if (!cronConfigured()) return refuse(503, "Deletion is not set up.");

  if (!ingestLimit(requestClientKey(request))) {
    return refuse(429, "Too many funnel posts. Try again in a minute.");
  }

  let body: IngestBody;
  try {
    const parsed = await readBoundedJson(request, MAX_INGEST_BYTES);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return refuse(400, "Invalid JSON body.");
    body = parsed as IngestBody;
  } catch (error) {
    const status = error instanceof RequestGuardError ? error.status : 400;
    return refuse(status, status === 413 ? `Body is too large. Limit is ${MAX_INGEST_BYTES} bytes.` : "Invalid JSON body.");
  }

  if (!FUNNEL_INGEST_SCHEMA_VERSIONS.includes(body.schemaVersion as never)) {
    return refuse(400, "Unsupported or missing schemaVersion.");
  }

  // The whole contract with this route: one array, of funnel events. No labels, no
  // crop samples, no pilot notes, no consent events — not rejected field by field but
  // simply never read, so there is no field here that could ever carry a face.
  const incoming = body.events;
  if (!Array.isArray(incoming)) return refuse(400, "events must be an array.");
  if (incoming.length > FUNNEL_INGEST_MAX_EVENTS) {
    return refuse(400, `Too many events. Limit is ${FUNNEL_INGEST_MAX_EVENTS} per request.`);
  }

  const now = Date.now();
  const events = incoming
    .map((event) => redactFunnelEvent(event, now, notice.startsAt))
    .filter((event): event is SentFunnelEvent => event !== null);
  const dropped = incoming.length - events.length;
  if (!events.length) return refuse(400, "No valid funnel events.");

  const supabase = await getSupabaseAdmin();
  if (!supabase) {
    return Response.json({ ok: false, accepted: 0, dropped, error: "not configured" }, { status: 503 });
  }

  const { error } = await supabase
    .from("funnel_events")
    .upsert(events.map((event) => ingestRow(event, now)), { onConflict: "id", ignoreDuplicates: true });
  if (error) return Response.json({ ok: false, accepted: 0, dropped, error: "store failed" }, { status: 500 });

  return Response.json({ ok: true, accepted: events.length, dropped }, { status: 202 });
}

/**
 * One row, from a body nobody authenticated.
 *
 * `session_id` is a `crypto.randomUUID()` value the tab generated and sent, so a caller can
 * put any string there. **This route cannot prevent that and does not pretend to.** What it
 * can do is bound the damage and keep it visible:
 *
 * - `metadata.source` is the constant above, so these rows are always separable from
 *   `ops-local` ones in any query an operator writes;
 * - `receivedAt` is ARU's own clock, so a skewed or forged `ts` is recoverable, and the
 *   daily deletion goes by it (`lib/server/usage-retention.ts`);
 * - `ignoreDuplicates` means a write can only ever ADD a row. Guessing an existing
 *   id gets you nothing: `/api/sync`'s plain upsert would have let a caller rewrite
 *   an operator's row through this door, which is the one place where "the same
 *   upsert as /api/sync" would have been a real hole.
 *
 * The consequence for anyone reading the table: treat `public-funnel` rows as a
 * population, not as evidence about any one visitor.
 */
function ingestRow(event: SentFunnelEvent, receivedAt: number) {
  return {
    id: event.id,
    kind: event.kind,
    visitor_id: VISITOR_NOT_COLLECTED,
    session_id: event.sessionId,
    props: event.props ?? null,
    metadata: { source: INGEST_SOURCE, receivedAt },
    ts: event.ts,
  };
}

/**
 * Same-origin only, with no configuration required.
 *
 * `/api/sync`'s guard defaults to allow-all when `SUPABASE_SYNC_ALLOWED_ORIGINS` is
 * unset, which is defensible behind a token and not here. So the default is the
 * request's own host, and `FUNNEL_INGEST_ALLOWED_ORIGINS` only widens it (a preview
 * deployment posting to production, say).
 *
 * A missing `Origin` is refused, and that is a spec claim rather than a guess. The
 * Fetch Standard's "append a request `Origin` header" (whatwg/fetch, `fetch.bs`,
 * fetched 2026-09-17 via raw.githubusercontent.com) appends the header whenever
 * "request's method is neither `GET` nor `HEAD`" — unconditionally, same-origin
 * included. So a POST with no `Origin` at all did not come from a page fetch.
 *
 * The same algorithm can set the value to the literal `null` under a `no-referrer`
 * policy, or under `strict-origin`-family policies on an https→http downgrade.
 * Neither applies to ARU's own flush — `next.config.ts` ships
 * `Referrer-Policy: strict-origin-when-cross-origin` and the flush is same-origin
 * https — and `new URL("null")` throws, so that case lands in the `catch` and is
 * refused like any other unparseable origin.
 *
 * None of this stops curl, which can send whatever `Origin` it likes. It is a CSRF
 * boundary, not an authentication one: it keeps some other site's page from posting
 * on a visitor's behalf. The limiter above is what handles a caller who is not a
 * browser at all.
 *
 * `x-forwarded-host` is trusted here, and that is sound for exactly that threat
 * model rather than by accident. A CSRF attacker is a page in a victim's browser:
 * the browser sets `Origin` itself and cannot be made to send `x-forwarded-host`, so
 * the pair cannot be matched up from a page. A caller who CAN set both is already
 * curl, which was never constrained by this check. Behind the edge the header is set
 * by the platform. (Supervisor probe, 2026-09-17: `origin: https://evil.example` with
 * `x-forwarded-host: evil.example` is accepted, and is the curl case, not a new one.)
 */
function originAllowed(request: Request) {
  const origin = request.headers.get("origin");
  // Doubly held, and deliberately left that way: deleting this line changes no
  // behaviour, because a null origin reaches `new URL(null)` below, which throws into
  // the catch. Kept because it states the rule where the spec citation above explains
  // it, and because the catch is one refactor away from being narrowed. A break-test
  // of this line alone therefore fails nothing — the guard's own tests fail when the
  // `originAllowed` CALL is removed, which is the subject they exist to protect.
  if (!origin) return false;

  const allowList = (process.env.FUNNEL_INGEST_ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (allowList.includes(origin)) return true;

  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;
  try {
    // Hosts rather than full origins: the scheme can differ between the browser and
    // the handler when TLS terminates at the edge.
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function refuse(status: number, error: string) {
  return Response.json({ ok: false, accepted: 0, error }, { status });
}
