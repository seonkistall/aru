import { DEVICE_DATA_KEY } from "./device-data";
import { dropDeleted, sessionGet, sessionSet } from "./session-store";

// Privacy-clean funnel analytics. First-party: events live in localStorage. They leave
// the device when an operator syncs their own from /ops, and, once the owner switches
// measurement on, part of each is sent by lib/funnel-flush.ts; what that part is stands in
// lib/funnel-contract.ts and on /privacy. NO selfies, NO free text, NO identifiers beyond
// a random visitor/session id. Props are coerced to primitives so a caller can never
// accidentally log PII or a large blob.
//
// Purpose: diagnose where sessions leave the scan and survey journeys. A
// commerce click is only an outbound action; it does not prove a purchase,
// product success, or a prevented failure.

export type FunnelEventKind =
  // A visitor opened a link someone shared: a type page (/t/{lang}/{type}?via=friend) or
  // an older mood link (#m=NNN on the landing page). Read client-side from the address
  // that is already open — no new network call and nothing extra leaves the device.
  | "share_landed"
  // The landing page itself, or its copy written for one language (/t/{lang}). Nothing was
  // recorded here at all, so "arrived at ARU" had no count and every ratio below started
  // somewhere further down the page.
  | "home_viewed"
  // /scan mount, as distinct from scan_started (the shutter). The gap between them
  // is where a camera permission denial lives, which was previously invisible:
  // a user who opened the camera and was refused left no trace in the funnel.
  | "scan_opened"
  // getUserMedia refused, the browser has no camera API at all, or the stream opened
  // and failed to attach. `reason` is one of
  // permission | busy | notfound | unsupported | attach.
  | "camera_blocked"
  // A camera that was already live stopped mid-session. Distinct from camera_blocked,
  // which is a camera that never opened: the permission is granted and the hardware
  // was working, so nothing on the block screen applies. `reason` is one of
  // muted | ended (the track itself died — another app took the camera) |
  // backgrounded (the tab was hidden or unloaded, which ARU does deliberately).
  // The two must be told apart before either is counted: only the first is a loss.
  | "camera_interrupted"
  | "scan_started"
  | "scan_completed"
  | "survey_viewed"
  | "survey_completed"
  | "reco_viewed"
  // /care mount. The page recorded only commerce_clicked, so a session that reached
  // the routine page and bought nothing was indistinguishable from one that never
  // got there.
  | "care_viewed"
  // /checkin mount — the landing page for every re-engagement email, and the only
  // measure of whether those emails bring anyone back.
  | "checkin_opened"
  // The weekly log. `log_saved` is recorded on the first save of a week and carries which
  // week it is since the first one logged, the only measure of who comes back in week 4.
  | "log_viewed"
  | "log_saved"
  | "share_clicked"
  | "commerce_clicked";

export type FunnelProps = Record<string, string | number | boolean>;

export type FunnelEvent = {
  id: string;
  kind: FunnelEventKind;
  visitorId: string;
  sessionId: string;
  props?: FunnelProps;
  ts: number;
};

const KEY = DEVICE_DATA_KEY.funnelEvents;
const VISITOR_KEY = DEVICE_DATA_KEY.funnelVisitor;
const SESSION_KEY = DEVICE_DATA_KEY.funnelSession;
const MAX_EVENTS = 1000;

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
}

// Stable across visits (localStorage). Random — not derived from any device or
// user attribute, so it cannot be linked back to a person.
function visitorId(): string {
  if (typeof window === "undefined") return "server";
  let id = localStorage.getItem(VISITOR_KEY);
  if (!id) {
    id = uid();
    localStorage.setItem(VISITOR_KEY, id);
  }
  return id;
}

// Resets per tab session (sessionStorage) — the unit the funnel ratios count.
function sessionId(): string {
  if (typeof window === "undefined") return "server";
  // A session from before a deletion would tie the visitor id made since to the old one.
  dropDeleted();
  let id = sessionGet(SESSION_KEY);
  if (!id) {
    id = uid();
    sessionSet(SESSION_KEY, id);
  }
  return id;
}

// Keep only small primitives; drop everything else so props stay non-identifying.
function sanitizeProps(props?: FunnelProps): FunnelProps | undefined {
  if (!props) return undefined;
  const clean: FunnelProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === "boolean") clean[key] = value;
    else if (typeof value === "string") clean[key] = value.slice(0, 40);
  }
  return Object.keys(clean).length ? clean : undefined;
}

/**
 * The stored events, or `[]` for anything that is not a list of them.
 *
 * `Array.isArray` rather than trusting the parse, because the two corruption modes used
 * to be handled differently for no reason. A truncated value throws in `JSON.parse`,
 * lands in the catch, returns `[]`, and the next `recordFunnelEvent` overwrites the key —
 * the store repairs itself. A value that PARSES to the wrong shape (`null`, a number, an
 * object, a string) took no such path: it was returned as-is, `recordFunnelEvent` called
 * `.push` on it, and the throw landed in the outer catch that exists so analytics can
 * never break the user flow. Nothing rewrote the key, so every later event on that device
 * hit the same throw — one bad value switched the funnel off permanently and silently,
 * for the whole life of the install, on the one measurement the product has of where
 * users leave. `/api/sync` already refuses a non-array `funnelEvents`; this is the
 * device-side half. Pinned in tests/funnel-store-shape.test.ts.
 */
export function getFunnelEvents(): FunnelEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? (parsed as FunnelEvent[]) : [];
  } catch {
    return [];
  }
}

export function funnelEventCount(): number {
  return getFunnelEvents().length;
}

export function recordFunnelEvent(kind: FunnelEventKind, props?: FunnelProps): FunnelEvent | null {
  if (typeof window === "undefined") return null;
  // The whole body is guarded: even reading localStorage/sessionStorage for the
  // visitor/session ids can throw (blocked cookies, private mode). Analytics
  // must never break the user flow — scan_started fires outside capture()'s own
  // try, so an escaping throw would hang the scan.
  try {
    const event: FunnelEvent = {
      id: uid(),
      kind,
      visitorId: visitorId(),
      sessionId: sessionId(),
      props: sanitizeProps(props),
      ts: Date.now(),
    };
    const all = getFunnelEvents();
    all.push(event);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX_EVENTS)));
    return event;
  } catch {
    return null;
  }
}

/**
 * A page-view event, recorded once per visit to a path rather than once per mount.
 *
 * The distinction is not pedantic, it is a measured defect. `LanguageProvider`
 * (`lib/i18n.tsx`) renders its children under `key={lang}`, and `getServerSnapshot()`
 * returns `"en"` so that SSR never flashes Korean. A client whose saved language is
 * anything else therefore hydrates as `en`, re-reads localStorage, changes that key,
 * and React UNMOUNTS and REMOUNTS the whole subtree. The remount is deliberate — it is
 * what makes plain `t()` calls pick up the saved language without subscribing to
 * context — but it resets every `useRef` guard and re-runs every empty-deps
 * `useEffect`, so each page-view event fired a second time.
 *
 * Measured on a production build at 360x800, one `goto` per row, counts read out of
 * `aru_funnel_events_v1`:
 *
 *   /         home_viewed      ko 2  ja 2  ar 2  |  en 1
 *   /scan     scan_opened      ko 2  ja 2  ar 2  |  en 1
 *   /survey   survey_viewed    ko 2  ja 2  ar 2  |  en 1
 *   /report   reco_viewed      ko 2  ja 2  ar 2  |  en 1
 *   /care     care_viewed      ko 2  ja 2  ar 2  |  en 1
 *   /checkin  checkin_opened   ko 2  ja 2  ar 2  |  en 1
 *   /#m=210   share_landed     ko 2  ja 2  ar 2  |  en 1
 *
 * So the inflation is language-correlated, and `en` — the one language that cannot
 * trigger it, because it is what the server already rendered — is the only one that
 * was ever right. For a Korean-market product that is every domestic user.
 *
 * What it did and did not corrupt, both checked rather than reasoned about:
 * `summarizeFunnel` and `funnelDropoff` count DISTINCT `sessionId`s per kind, so a
 * duplicate inside one session does not move `steps` or any ratio built on it — the
 * probe above read `sessions=1` on every doubled row. What it does move is every raw
 * count: `funnelEventCount()`, `FunnelSummary.events`, the `exportFunnelEvents()` CSV,
 * anything `/api/sync` would ingest, and the rate at which the MAX_EVENTS ring buffer
 * evicts a device's oldest history.
 *
 * The guard is scoped to the path rather than to the session, because a genuine second
 * view must still count: back from /report to /survey and forward again records a
 * second `survey_viewed` and a second `reco_viewed` under `en` too, and suppressing
 * those would trade one wrong number for another. The remount happens with no
 * navigation between it and the first mount, which is exactly what this distinguishes.
 * A reload or a fresh tab is a new document and so a new module scope, and records
 * again — as it should.
 *
 * Pinned by tests/e2e/funnel-page-view-once.regression-20.spec.ts.
 */
const pageViewPath = { current: null as string | null };
const pageViewedHere = new Set<FunnelEventKind>();

// This page came up by itself, after another window deleted the device's data. Nobody opened
// it, and recording a view would put a visitor id back on the device just cleared. Holds until
// someone presses something, and not only on this path: /report without a result goes on to
// /survey by itself.
let openedByNobody = false;

/** Loads the page again without the view that a visitor's own reload records. */
export function reloadUnseen(): void {
  try {
    // Not `sessionSet`, which would date the device it finds empty.
    sessionStorage.setItem(DEVICE_DATA_KEY.reloaded, "1");
  } catch {
    // Refused, and then no other window's deletion is heard of either.
  }
  window.location.reload();
}

function takeReloaded(): boolean {
  try {
    const reloaded = sessionStorage.getItem(DEVICE_DATA_KEY.reloaded) !== null;
    if (reloaded) sessionStorage.removeItem(DEVICE_DATA_KEY.reloaded);
    return reloaded;
  } catch {
    return false;
  }
}

function enterPageViewPath(path: string) {
  if (pageViewPath.current !== path) {
    if (pageViewPath.current === null && takeReloaded()) {
      openedByNobody = true;
      window.addEventListener("click", () => void (openedByNobody = false), { capture: true, once: true });
    }
    pageViewPath.current = path;
    pageViewedHere.clear();
  }
}

/**
 * Tell the page-view guard that the app is now on `path`, whether or not that page
 * records a page view of its own. Called on every client navigation by
 * `app/components/page-view-scope.tsx`, which sits in the root layout OUTSIDE
 * `LanguageProvider` and so is never remounted by its `key={lang}` change.
 *
 * Without it the guard only learnt the path from pages that record: /report → /privacy
 * (records nothing) → back to /report left the guard on /report and swallowed the
 * second, genuine `reco_viewed`. Measured before this function existed, on the branch
 * that introduced `recordPageView`: `afterBack={"reco_viewed":1}` under both en and ko.
 */
export function notePageViewNavigation(path: string) {
  enterPageViewPath(path);
}

export function recordPageView(kind: FunnelEventKind, props?: FunnelProps): FunnelEvent | null {
  if (typeof window === "undefined") return null;
  let path = "";
  try {
    path = window.location.pathname;
  } catch {
    /* same defensive posture as recordFunnelEvent: analytics never breaks a render */
  }
  enterPageViewPath(path);
  if (openedByNobody || pageViewedHere.has(kind)) return null;
  pageViewedHere.add(kind);
  return recordFunnelEvent(kind, props);
}

/**
 * The two fields every counter below actually reads.
 *
 * Both `summarizeFunnel` and `funnelDropoff` count SESSIONS per kind; neither has ever
 * touched `visitorId`, `id` or `props`. Naming that lets the server-side aggregate in
 * `lib/funnel-aggregate.ts` call them over rows it selected WITHOUT `visitor_id`,
 * instead of inventing a placeholder visitor id for a field nothing reads. The
 * narrowing is what makes "the aggregate never reads a visitor" checkable at the type
 * level as well as in the SQL.
 */
export type FunnelCountable = Pick<FunnelEvent, "kind" | "sessionId">;

export type FunnelSummary = {
  events: number;
  sessions: number;
  steps: Record<FunnelEventKind, number>; // sessions that reached each step
  // Legacy property name: completed-scan sessions that opened a merchant link.
  // Do not present this as a purchase or efficacy outcome.
  failurePreventionConversion: number;
  // That ratio's numerator as a count: sessions that completed a scan AND opened a
  // merchant link. NOT `steps.commerce_clicked`, which also counts clicks from /care
  // and from survey-only sessions with no scan; printed beside "Of N completed scans"
  // that raw step could claim more conversions than there were scans.
  scanCommerceSessions: number;
  surveyCompletion: number; // completed-survey sessions / survey-viewed sessions
  shareRate: number; // sessions that shared a result / sessions that saw their picks
  // Share arrivals that finished the test or a photo. The denominator is share
  // ARRIVALS, not all sessions: this is the receiving half of the only organic
  // acquisition loop the product has, and shareRate alone gives it no denominator.
  // One caveat before anyone reads this as a viral coefficient: the sets are
  // unordered, so a sender who opens their own link in a new tab (a fresh
  // sessionId) counts as an arrival.
  viralActivation: number;
  // Sessions that opened /scan and reached the shutter. The camera step was the
  // funnel's own anchor, so everything it lost before the shutter — permission
  // refused, camera busy, no camera, or simply backing out — counted as nothing
  // having happened. Denominator is scan_opened sessions.
  captureStart: number;
  // The measurable part of that loss: sessions that opened /scan and hit a camera
  // dead-end. Same denominator, but the two are NOT a partition in either direction:
  // a session that leaves without being refused is in neither, and one that is
  // refused, retries and then captures is in both, so they can also sum above 1.
  cameraBlockRate: number;
  // The recommendation's own number: sessions that viewed the reco AND opened a
  // merchant link, over sessions that viewed the reco. Conditioned on reco_viewed the
  // way captureStart is conditioned on scan_opened, so the numerator is an
  // INTERSECTION and this cannot exceed 1. Distinct from
  // failurePreventionConversion, which divides by completed scans: that one answers
  // "does a scan lead anywhere", this one answers "do the reasons move anyone".
  //
  // What it does NOT mean, in the order the mistakes are likely:
  // - Not a purchase. A commerce click is an outbound action, as the header says.
  // - Not "clicks caused by the reasons". reco_viewed fires on /report mount, but
  //   commerce_clicked ALSO fires from /care (placement "care", vs /report's
  //   "report_product" / "report_summary") and from the product under a photo on /scan
  //   ("scan_point"), and /care is reachable from the nav on every page. A session that
  //   viewed /report and clicked on one of those lands in the numerator with no reco
  //   click in it, so this INFLATES. It is not filtered by
  //   placement because the server-side aggregate never selects props
  //   (FUNNEL_AGGREGATE_COLUMNS) and FunnelCountable has no field for them — filtering
  //   here would either widen that select list, undoing a deliberate privacy
  //   narrowing, or make the two /ops panels print different numbers under one name.
  // - Not ordered. The sets are unordered, like viralActivation's: a click recorded
  //   before the reco view in the same session still counts.
  // A session that clicked only from /care and never reached /report is in neither
  // the numerator nor the denominator, which is correct — it saw no reco.
  recoCommerceRate: number;
};

export const FUNNEL_ORDER: FunnelEventKind[] = [
  "home_viewed",
  "share_landed",
  "scan_opened",
  "camera_blocked",
  "camera_interrupted",
  "scan_started",
  "scan_completed",
  "survey_viewed",
  "survey_completed",
  "reco_viewed",
  "care_viewed",
  "checkin_opened",
  "log_viewed",
  "log_saved",
  "share_clicked",
  "commerce_clicked",
];

export function summarizeFunnel(events: FunnelCountable[] = getFunnelEvents()): FunnelSummary {
  const sessions = new Set(events.map((event) => event.sessionId));
  const reached = (kind: FunnelEventKind) => new Set(events.filter((event) => event.kind === kind).map((event) => event.sessionId));

  const steps = {} as Record<FunnelEventKind, number>;
  const reachedSets = {} as Record<FunnelEventKind, Set<string>>;
  for (const kind of FUNNEL_ORDER) {
    const set = reached(kind);
    reachedSets[kind] = set;
    steps[kind] = set.size;
  }

  // Conditioned on sessions that completed a scan, so the numerator must be the
  // subset of that step's sessions which ALSO completed a scan — commerce can fire
  // on survey-only paths with no scan_completed, which would otherwise push the
  // ratio above 1.0.
  const completedSet = reachedSets.scan_completed;
  const withinCompleted = (kind: FunnelEventKind) => [...reachedSets[kind]].filter((id) => completedSet.has(id)).length;
  const ratio = (num: number) => (completedSet.size ? num / completedSet.size : 0);
  const surveyViewedSet = reachedSets.survey_viewed;
  const completedAfterView = [...reachedSets.survey_completed].filter((id) => surveyViewedSet.has(id)).length;
  const landedSet = reachedSets.share_landed;
  // A friend's link leads to the test, and the photo is optional, so finishing either one
  // counts. Counting captures alone reported 0% for a visitor who took the test and shared.
  const landedThenActed = [...landedSet].filter((id) => reachedSets.survey_completed.has(id) || reachedSets.scan_completed.has(id)).length;
  // Conditioned on scan_opened for the same reason the ratios above are conditioned
  // on scan_completed: scan_started can exist without it in a log recorded before
  // scan_opened was fired at all, and an unconditioned numerator would read >1.
  const openedSet = reachedSets.scan_opened;
  const withinOpened = (kind: FunnelEventKind) => [...reachedSets[kind]].filter((id) => openedSet.has(id)).length;
  const ofOpened = (num: number) => (openedSet.size ? num / openedSet.size : 0);
  // Same intersection rule again, one step further down: commerce_clicked fires on
  // survey-only and /care-only paths that never saw a reco, and an unconditioned
  // numerator would read >1 on a log where those outnumber the reco views.
  const recoViewedSet = reachedSets.reco_viewed;
  const clickedWithinReco = [...reachedSets.commerce_clicked].filter((id) => recoViewedSet.has(id)).length;
  // The share button is on the result, with a photo or without one.
  const sharedWithinReco = [...reachedSets.share_clicked].filter((id) => recoViewedSet.has(id)).length;
  const scanCommerceSessions = withinCompleted("commerce_clicked");

  return {
    events: events.length,
    sessions: sessions.size,
    steps,
    failurePreventionConversion: ratio(scanCommerceSessions),
    scanCommerceSessions,
    surveyCompletion: surveyViewedSet.size ? completedAfterView / surveyViewedSet.size : 0,
    shareRate: recoViewedSet.size ? sharedWithinReco / recoViewedSet.size : 0,
    viralActivation: landedSet.size ? landedThenActed / landedSet.size : 0,
    captureStart: ofOpened(withinOpened("scan_started")),
    cameraBlockRate: ofOpened(withinOpened("camera_blocked")),
    recoCommerceRate: recoViewedSet.size ? clickedWithinReco / recoViewedSet.size : 0,
  };
}

export type FunnelStage = {
  kind: FunnelEventKind;
  label: string;
  count: number;
  ofStart: number; // fraction of scan_started sessions still present
  dropFromPrev: number; // fraction lost since the previous stage
};

// The linear conversion path (share is a side branch, excluded here).
const STAGE_ORDER: { kind: FunnelEventKind; label: string }[] = [
  { kind: "scan_opened", label: "촬영 화면" },
  { kind: "scan_started", label: "스캔 시작" },
  { kind: "scan_completed", label: "스캔 완료" },
  { kind: "survey_completed", label: "설문 완료" },
  { kind: "reco_viewed", label: "추천 조회" },
  { kind: "commerce_clicked", label: "구매 클릭" },
];

// A true cumulative funnel: a session counts at stage i only if it reached that
// stage AND every earlier stage. This stays monotonic (never >100%, never a negative
// drop) even though the raw per-step counts are independent per-session sets where
// survey/reco/commerce can fire with no scan — a survey-only session simply isn't in
// the scan funnel.
//
// The anchor is `scan_opened` UNION `scan_started`, not `scan_opened` alone, and the
// union is the whole point. `scan_opened` fires on /scan entry and `scan_started` at
// the shutter, so in any log recorded since `scan_opened` existed the second implies
// the first and the union IS the `scan_opened` set — the camera loss the funnel used
// to hide (permission refused, camera busy, no camera, or backing out) now appears as
// the drop into 스캔 시작. In a log recorded BEFORE it existed there are no
// `scan_opened` rows at all, and anchoring on that kind alone would intersect every
// later stage against the empty set and zero the whole chart. Such a session enters at
// its own 스캔 시작 instead, and the camera bar reads a 0% drop for it — "not measured
// here", which is true, rather than "nothing happened", which is not.
//
// The cost of that, stated because it is not visible in the chart: a log MIXING the two
// generations understates the camera drop, since the older sessions contribute to the
// anchor without ever being able to contribute a loss. Once every log in hand carries
// `scan_opened` the union is a no-op and the understatement is gone. Pinned in
// tests/funnel.test.ts.
export function funnelDropoff(events: FunnelCountable[] = getFunnelEvents()): FunnelStage[] {
  const sessionsFor = (kind: FunnelEventKind) => new Set(events.filter((event) => event.kind === kind).map((event) => event.sessionId));
  const anchor = new Set([...sessionsFor("scan_opened"), ...sessionsFor("scan_started")]);
  const start = anchor.size;
  let running: Set<string> | null = null;
  let prevCount = start;
  return STAGE_ORDER.map((stage, index) => {
    // Someone who already has a result goes from the photo straight to it, without a new
    // survey_completed. Seeing the picks means the answers were there.
    const answered = stage.kind === "survey_completed" ? [...sessionsFor("reco_viewed")] : [];
    const set = index === 0 ? anchor : new Set([...sessionsFor(stage.kind), ...answered]);
    running = running === null ? set : new Set([...running].filter((id) => set.has(id)));
    const count = running.size;
    const result: FunnelStage = {
      kind: stage.kind,
      label: stage.label,
      count,
      ofStart: start ? count / start : 0,
      dropFromPrev: index === 0 || !prevCount ? 0 : 1 - count / prevCount,
    };
    prevCount = count;
    return result;
  });
}

export function exportFunnelEvents() {
  const rows = getFunnelEvents();
  const header = ["id", "kind", "visitorId", "sessionId", "props", "ts"];
  const esc = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [
    header.join(","),
    ...rows.map((row) =>
      header.map((key) => esc(key === "props" ? JSON.stringify(row.props ?? {}) : row[key as keyof FunnelEvent])).join(",")
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `aru-funnel-events-${rows.length}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function clearFunnelEvents() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY);
}

// /care's openCareLink writes a care intent (lib/store.ts) AND a commerce_clicked row
// for each purchase link, with placement `care_<lang>` (or "care" when the link has
// none). /report's merchant links (ProductCard "report_product", the summary link
// "report_summary") and the one under a photo on /scan ("scan_point") write only the
// commerce_clicked row.
function isCarePlacement(placement: unknown): boolean {
  return placement === "care" || (typeof placement === "string" && placement.startsWith("care_"));
}

/**
 * The commerce_clicked rows on this device, split by whether /care wrote them. /privacy's
 * "product and consultation link records" count used to read the care intents alone and
 * showed 0 after any number of /report clicks; it now adds `other` and the `care` rows
 * that have no purchase care intent left beside them (an earlier "delete link history"
 * removed only the intents, and a refused intent write keeps the row).
 */
export function commerceClickCounts(): { care: number; other: number } {
  const clicks = getFunnelEvents().filter((event) => event?.kind === "commerce_clicked");
  const care = clicks.filter((event) => isCarePlacement(event.props?.placement)).length;
  return { care, other: clicks.length - care };
}

/**
 * Remove every commerce_clicked row (/report's and /care's) and keep the rest of the
 * log, for /privacy's "delete link history" button, which used to clear only the care
 * intents and left every click row in this store.
 *
 * The flush cursor (`markFunnelEventsFlushed` in lib/funnel-flush.ts) is left alone: it
 * is a set of ids, `pendingFunnelEvents` only filters the log against it, so dropping
 * rows can never make a sent row pending again or hide an unsent one. Guarded like
 * `recordFunnelEvent`, so a refused write cannot break the page.
 */
export function clearCommerceClickEvents() {
  if (typeof window === "undefined") return;
  try {
    const all = getFunnelEvents();
    const kept = all.filter((event) => event?.kind !== "commerce_clicked");
    if (kept.length !== all.length) localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Nothing removed; the count re-read after this call still shows the rows.
  }
}
