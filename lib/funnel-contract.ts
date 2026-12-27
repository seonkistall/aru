import { FUNNEL_ORDER, type FunnelEvent, type FunnelEventKind, type FunnelProps } from "./funnel";

/**
 * What a funnel event is allowed to be, stated once for both ends of the wire.
 *
 * This module exists because the same allowlist has to hold in two places that do not
 * share a runtime: the browser flush (`lib/funnel-flush.ts`) and the public ingest
 * route (`app/api/funnel/route.ts`). The browser copy is a **courtesy** — `/api/funnel`
 * is unauthenticated, so anyone with curl can POST whatever they like and never run a
 * line of ARU's client code. The server therefore has to re-derive the same answer,
 * and two copies of an allowlist drift. This is one copy, imported by both.
 *
 * Nothing here touches `window`, `localStorage`, `process.env` or the network, which
 * is what makes it importable from a route handler. Keep it that way.
 *
 * `tests/funnel-ingest.test.ts` fails if the route re-declares any of this locally.
 */

/**
 * The body `POST /api/funnel` accepts. v1 is refused rather than kept for old bundles: it
 * carried the visitor number, and a build that sends it has no notice and no off switch.
 */
export const FUNNEL_INGEST_SCHEMA_VERSIONS = ["2026-12-27.funnel.v2"] as const;
export type FunnelIngestSchemaVersion = (typeof FUNNEL_INGEST_SCHEMA_VERSIONS)[number];
export const FUNNEL_INGEST_SCHEMA: FunnelIngestSchemaVersion = "2026-12-27.funnel.v2";

/** A usage record as it leaves the browser: the one on the device without its visitor number. */
export type SentFunnelEvent = Omit<FunnelEvent, "visitorId">;

/**
 * Events per request. 100 × ~200 bytes sits an order of magnitude under the byte cap,
 * so the byte cap is what actually bites and this is the belt to its braces: a body of
 * 10,000 tiny events is refused on the count before anything iterates it.
 */
export const FUNNEL_INGEST_MAX_EVENTS = 100;

/**
 * How long the server keeps a record a browser sent, in days from when it arrived. /privacy
 * says 60: the daily job goes by this, so a run or two may fail and a database backup may
 * hold a deleted row for another week without that sentence becoming false.
 */
export const USAGE_RETENTION_DAYS = 50;

/**
 * What the route answers while measurement is off or has not begun, by its own clock. Its own
 * status because the browser then drops those records: they are from before the start, even if
 * the device's clock says otherwise. A 503 means "could not store them", and they are kept.
 */
export const FUNNEL_NOT_MEASURING = 409;

/** Same 40 characters `sanitizeProps` applies on-device. Re-applied, never trusted. */
export const FUNNEL_PROP_STRING_MAX = 40;

/** Ids are opaque to ARU; this only stops a megabyte of "id" reaching a text column. */
export const FUNNEL_ID_MAX = 64;

/**
 * Plausibility window for a client clock, not a security control.
 *
 * `ts` is whatever the visitor's device said, so it is forgeable like everything else
 * in the body. What the window does buy: a row stamped 1970 or 2091 poisons every
 * `funnel_events (kind, ts)` range query an operator will ever run, and dropping it
 * costs nothing. The upper bound is generous because a device clock an hour fast is
 * ordinary; the route also records its own `receivedAt`, which is the timestamp to
 * trust when the two disagree.
 */
export const FUNNEL_TS_MIN = Date.UTC(2020, 0, 1);
export const FUNNEL_TS_FUTURE_SLACK_MS = 24 * 60 * 60 * 1000;

/**
 * The prop keys each event kind may send off the device.
 *
 * `sanitizeProps` in `lib/funnel.ts` coerces values to primitives and caps strings,
 * which is what keeps a blob or an object out. It does not and cannot bound the
 * *keys*: a future call site recording a survey completion with a `{ note: freeText }`
 * prop passes that filter intact. On-device that is a contained mistake. Across a
 * network it is an egress of free text, so the boundary gets its own allowlist.
 *
 * Every entry is a key some call site actually passes today, and every one is named in the
 * notice on /privacy ("무엇을 보내나요"). `tests/funnel-flush.test.ts` fails if a call site
 * anywhere in `app/` or `lib/` uses a key that is neither here nor in
 * `FUNNEL_DEVICE_ONLY_KEYS`.
 */
export const FUNNEL_PROP_KEYS: Record<FunnelEventKind, readonly string[]> = {
  home_viewed: [],
  share_landed: [],
  scan_opened: [],
  camera_blocked: ["reason"],
  camera_interrupted: ["reason"],
  scan_started: [],
  scan_completed: [],
  survey_viewed: [],
  survey_completed: [],
  reco_viewed: [],
  care_viewed: [],
  checkin_opened: [],
  log_viewed: [],
  log_saved: ["week"],
  share_clicked: ["surface", "mode"],
  commerce_clicked: ["placement", "merchant"],
};

/**
 * Recorded on the device and never sent: how a photo was taken and read, how many concerns
 * were picked and how many products were shown. The notice says photos, answers and picks
 * are not in the records, and nothing on /ops reads these.
 */
export const FUNNEL_DEVICE_ONLY_KEYS: Partial<Record<FunnelEventKind, readonly string[]>> = {
  scan_started: ["mode"],
  scan_completed: ["retake", "source"],
  survey_completed: ["concerns", "hasScan"],
  reco_viewed: ["scanApplied", "picks"],
};

export function redactFunnelProps(kind: FunnelEventKind, props: unknown): FunnelProps | undefined {
  if (!props || typeof props !== "object" || Array.isArray(props)) return undefined;
  const allowed = FUNNEL_PROP_KEYS[kind] ?? [];
  const clean: FunnelProps = {};
  // Driven by the allowlist, never by the object's own keys: iterating what arrived
  // would let an unknown key through the moment the filter below is relaxed.
  for (const key of allowed) {
    const value = (props as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === "boolean") clean[key] = value;
    else if (typeof value === "string") clean[key] = value.slice(0, FUNNEL_PROP_STRING_MAX);
  }
  return Object.keys(clean).length ? clean : undefined;
}

/**
 * Rebuild one event from an allowlist, field by field.
 *
 * Constructed, never spread. On the browser side a stored event is JSON that was on
 * disk in a browser ARU does not control; on the server side it is a JSON object from
 * the open internet. Either way `{ ...event }` forwards whatever a future version, a
 * bug, a hand-edited localStorage entry or an attacker put on it. The visitor number is
 * left behind here: /privacy says it stays in the browser.
 *
 * Returns null — drop the event — rather than throwing, for a kind that is not in
 * `FUNNEL_ORDER`, an empty or missing id, an empty session id, or a timestamp outside the
 * plausibility window or before `since`, the day the notice says sending starts.
 */
export function redactFunnelEvent(event: unknown, now = Date.now(), since = FUNNEL_TS_MIN): SentFunnelEvent | null {
  if (!event || typeof event !== "object") return null;
  const { id, kind, sessionId, props, ts } = event as Partial<Record<keyof FunnelEvent, unknown>>;
  if (!FUNNEL_ORDER.includes(kind as FunnelEventKind)) return null;
  if (typeof id !== "string" || !id) return null;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return null;
  if (ts < Math.max(FUNNEL_TS_MIN, since) || ts > now + FUNNEL_TS_FUTURE_SLACK_MS) return null;
  // The column is `not null`, and "" satisfies that while being unusable: a row with no
  // session id is in no funnel and counts towards no ratio.
  const session = String(sessionId ?? "").slice(0, FUNNEL_ID_MAX);
  if (!session) return null;
  return {
    id: id.slice(0, FUNNEL_ID_MAX),
    kind: kind as FunnelEventKind,
    sessionId: session,
    props: redactFunnelProps(kind as FunnelEventKind, props),
    ts,
  };
}
