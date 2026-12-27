import { DEVICE_DATA_KEY, USAGE_SENDING_KEY } from "./device-data";
import {
  FUNNEL_DEVICE_ONLY_KEYS,
  FUNNEL_INGEST_MAX_EVENTS,
  FUNNEL_INGEST_SCHEMA,
  FUNNEL_NOT_MEASURING,
  FUNNEL_PROP_KEYS,
  redactFunnelEvent,
  USAGE_RETENTION_DAYS,
  type FunnelIngestSchemaVersion,
  type SentFunnelEvent,
} from "./funnel-contract";
import { getFunnelEvents, type FunnelEvent } from "./funnel";
import { measurementNotice, startsHere } from "./measurement";

/**
 * Send funnel events off the device, once somebody deliberately turns it on.
 *
 * `lib/funnel.ts` records to localStorage. The only other way those records leave a browser
 * is an operator pressing sync on `/ops`, which is 404'd in production by `proxy.ts` and
 * needs `SUPABASE_SYNC_TOKEN` typed in. This module is the automatic one, and it is off.
 *
 * It sends only while all of these hold, and each is a sentence in the notice on /privacy:
 * the owner switched measurement on and filled in every fact the notice states
 * (`lib/measurement.ts`), the effective date has come, this browser has not switched it off,
 * and the record was made on or after that date and not while it was switched off.
 *
 * READ `docs/funnel-flush-design.md` BEFORE TURNING IT ON. The transport working is not
 * permission: §5 and §10 of that doc list what only the owner can answer.
 */

export const FUNNEL_FLUSH_FLAG = "NEXT_PUBLIC_FUNNEL_FLUSH";

/**
 * The ingest endpoint, and the reason it is not `/api/sync`.
 *
 * `POST /api/sync` requires `SUPABASE_SYNC_TOKEN`, and anything a page can send a
 * visitor can read: put that token in `NEXT_PUBLIC_*` and it is inlined into every
 * client bundle; fetch it from an endpoint and that endpoint is the unauthenticated
 * ingest you were trying to avoid, now handing out a service-role-adjacent secret.
 * So the flush gets a route built for an untrusted caller instead of a token it
 * cannot hold. `tests/funnel-flush.test.ts` still pins the 401 from `/api/sync`.
 */
export const FUNNEL_FLUSH_ENDPOINT = "/api/funnel";

/** One definition, shared with the route, so the client cannot send a body the server refuses on count. */
export const FUNNEL_FLUSH_MAX_EVENTS = FUNNEL_INGEST_MAX_EVENTS;

/** Re-exported so existing importers keep one source of truth — see `lib/funnel-contract.ts`. */
export { FUNNEL_DEVICE_ONLY_KEYS, FUNNEL_PROP_KEYS, redactFunnelEvent };

const CURSOR_KEY = DEVICE_DATA_KEY.funnelFlushed;

/** This browser was switched off on /privacy. A browser that refuses storage holds no
 *  records either, so nothing is sent from it and it counts as off. */
export function usageSendingOff(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(USAGE_SENDING_KEY) !== null;
  } catch {
    return true;
  }
}

/**
 * The switch on /privacy. Returns whether the browser kept it, so the page never shows a
 * choice that did not take.
 *
 * Switching on retires everything recorded so far: what was made while it was off is not
 * sent later. By id and not by time, because a clock set back in between would let some of
 * it through. If the ids cannot be saved, it stays off.
 */
export function setUsageSending(on: boolean): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (!on) localStorage.setItem(USAGE_SENDING_KEY, "off");
    else if (markFunnelEventsFlushed(getFunnelEvents().map((event) => event?.id))) localStorage.removeItem(USAGE_SENDING_KEY);
    return usageSendingOff() !== on;
  } catch {
    return false;
  }
}

/**
 * The oldest record that may leave this browser now, or null when none may.
 *
 * Not older than the server keeps them: a tab closed during a send never hears the answer, so
 * the same record is offered again on the next visit, and after the daily deletion the server
 * would store it a second time.
 */
function sendingSince(now: number): number | null {
  const notice = measurementNotice();
  if (!notice || usageSendingOff()) return null;
  const start = startsHere(notice);
  return now >= start ? Math.max(start, now - USAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000) : null;
}

/**
 * The request body for a flush: funnel events and nothing else.
 *
 * Emphatically NOT `buildLocalSyncPayload()`, and no longer even the same *shape*.
 * That helper is what `/ops` posts and it reads `getCropSamples()` — consented face
 * images as data URLs — plus labels, pilot notes and the consent audit log. Those
 * travel on an operator's deliberate action behind a typed token. Cycle 6 kept the
 * `GyeolSyncPayload` shape here with the four arrays pinned empty; this body has no
 * field for them at all, so the mistake is now unrepresentable rather than merely
 * tested for, and `/api/funnel` reads nothing but `events`.
 */
export type FunnelFlushBody = {
  schemaVersion: FunnelIngestSchemaVersion;
  events: SentFunnelEvent[];
};

export function buildFunnelFlushBody(events: FunnelEvent[], now = Date.now()): FunnelFlushBody {
  return {
    schemaVersion: FUNNEL_INGEST_SCHEMA,
    events: events
      .map((event) => redactFunnelEvent(event, now))
      .filter((event): event is SentFunnelEvent => event !== null)
      .slice(0, FUNNEL_FLUSH_MAX_EVENTS),
  };
}

function readCursor(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const parsed = JSON.parse(localStorage.getItem(CURSOR_KEY) || "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * Events recorded on this device since `since` that no server has acknowledged.
 *
 * Older ones are left out here rather than retired: a full log of them would otherwise fill
 * the first ten sends with nothing.
 *
 * The cursor is a set of ids rather than a high-water timestamp because the event log
 * is capped at `MAX_EVENTS` and trimmed from the front, so a timestamp cursor would
 * silently skip whatever was trimmed between two flushes.
 */
export function pendingFunnelEvents(events: FunnelEvent[] = getFunnelEvents(), since = 0): FunnelEvent[] {
  const sent = readCursor();
  return events.filter((event) => event?.ts >= since && !sent.has(event.id));
}

/**
 * Record that these ids will never need sending again.
 *
 * Called with the ids as they are stored on this device, which is why the caller
 * passes the events it *attempted* rather than the redacted ones it sent. Two ways
 * that mattered, both of which left a device re-POSTing the same events on every
 * page-hide for the life of the browser profile:
 *
 * - an id longer than `FUNNEL_ID_MAX` is truncated by `redactFunnelEvent`, so the
 *   cursor would store a prefix that `pendingFunnelEvents` never matches;
 * - an event the redactor drops outright (a retired kind, a 1970 timestamp) never
 *   reached the cursor at all, and being undeliverable it would be re-offered,
 *   re-dropped and re-offered again forever.
 *
 * Only ever called after a 2xx, when the server says measurement is off, when the redactor
 * left nothing to send, or when the visitor switches sending back on. Returns whether the browser kept them. This is
 * also why the transport is `fetch` with `keepalive` and not `navigator.sendBeacon`:
 * sendBeacon reports only whether the request was queued, never what the server said,
 * so a beacon flush would advance this cursor over a 401 and destroy exactly the
 * events it was meant to deliver.
 */
export function markFunnelEventsFlushed(ids: string[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    const sent = readCursor();
    for (const id of ids) sent.add(id);
    // Bounded the same way the event log is: keep the most recent ids, since an id
    // older than the trimmed log can never be offered again.
    const kept = [...sent].slice(-2000);
    localStorage.setItem(CURSOR_KEY, JSON.stringify(kept));
    return true;
  } catch {
    // A refused write means the next flush re-sends; the route ignores an id it has
    // already stored, so a duplicate is a no-op server-side. Losing the cursor is
    // safe, losing events is not.
    return false;
  }
}

export type FunnelFlushOutcome =
  | "disabled" // not switched on, not started yet, or switched off here — no request was made
  | "empty" // nothing pending, or nothing pending survived redaction
  | "sent"
  | "rejected" // the server answered, and said no
  | "failed"; // the request never got an answer

export type FunnelFlushResult = {
  outcome: FunnelFlushOutcome;
  attempted: number;
  status?: number;
};

/**
 * Flush pending events. Returns what happened rather than throwing: this runs on a
 * page-hide path where an escaping rejection would surface as an unhandled rejection
 * in a user's console, and analytics must never be able to break the user flow.
 */
export async function flushFunnelEvents(options: {
  fetchImpl?: typeof fetch;
  endpoint?: string;
  events?: FunnelEvent[];
  now?: number;
} = {}): Promise<FunnelFlushResult> {
  const now = options.now ?? Date.now();
  const since = sendingSince(now);
  if (since === null) return { outcome: "disabled", attempted: 0 };

  const pending = pendingFunnelEvents(options.events, since).slice(0, FUNNEL_FLUSH_MAX_EVENTS);
  if (!pending.length) return { outcome: "empty", attempted: 0 };

  const attemptedIds = pending.map((event) => event.id);
  const body = buildFunnelFlushBody(pending, now);
  if (!body.events.length) {
    // Nothing survived redaction, so there is nothing a server could accept. Retire
    // the ids rather than offering them again on every page-hide forever.
    markFunnelEventsFlushed(attemptedIds);
    return { outcome: "empty", attempted: 0 };
  }

  const send = options.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!send) return { outcome: "failed", attempted: pending.length };

  try {
    const response = await send(options.endpoint ?? FUNNEL_FLUSH_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
    if (response.status === FUNNEL_NOT_MEASURING) markFunnelEventsFlushed(attemptedIds);
    if (!response.ok) return { outcome: "rejected", attempted: pending.length, status: response.status };
    markFunnelEventsFlushed(attemptedIds);
    return { outcome: "sent", attempted: pending.length, status: response.status };
  } catch {
    return { outcome: "failed", attempted: pending.length };
  }
}
