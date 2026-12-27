// The session-scoped values the /scan → /survey → /report → /care funnel hands from
// one screen to the next, with an in-memory fallback for the browsers that refuse to
// store them.
//
// Why it exists. `/survey`'s submit wrote the answers to `sessionStorage` and, on a
// throw, showed "설문을 저장하지 못했어요…" and returned; `/report` and `/care` read the
// same answers back out of `sessionStorage` and nowhere else. So in a browser that
// refuses site storage the funnel ENDED at `/survey`: no report, no merchant link.
// Three ways a browser gets there, all of them real: Chrome with "block all cookies",
// where touching `window.sessionStorage` throws a SecurityError; some in-app browsers;
// and a full quota, which throws on the write only.
//
// Scope, deliberately narrow. This is the fallback for the keys those four screens
// pass between themselves and nothing else. The one thing it writes to `localStorage` is
// the time below, which a deletion is recognised by. It holds no consent — `lib/consent.ts` keeps its own storage and
// keeps it where it is. `clearAllDeviceData` empties the Map below, so "내 기기 데이터
// 삭제" still clears everything ARU put in this browser.
//
// The limit, stated rather than hidden. The Map is module state, so it survives
// `router.push` (app-router navigation keeps the JS context alive) and does NOT survive
// a full page reload or a new tab. A visitor whose browser refuses storage gets the
// funnel from /survey through /report to /care; a reload puts them back at the start.
const memory = new Map<string, string>();

/**
 * When ARU first kept something on this device, and the same time in every tab that holds
 * something. "Delete everything" takes the device's away, so a tab whose copy no longer
 * matches holds what was deleted, and that is neither read nor saved again. An event alone
 * does not reach a tab that was on another site, or put aside by the browser. Neither copy
 * leaves the browser.
 */
export const DEVICE_START_KEY = "aru_device_start_v1";
export const TAB_START_KEY = "aru_tab_start_v1";

// This page's own copy. A page the browser put aside still shows what the tab held then.
let pageStart: string | null = null;

/** What this tab holds was deleted. Never true where the browser refuses `localStorage`. */
export function tabIsStale(): boolean {
  const own = storedOrKept(TAB_START_KEY);
  return own !== null && differsFromDevice(own);
}

/** What this tab holds was kept since the last deletion. */
export function tabIsCurrent(): boolean {
  const own = storedOrKept(TAB_START_KEY);
  return own !== null && !differsFromDevice(own);
}

/** What this page shows was deleted. */
export function pageIsStale(): boolean {
  return pageStart !== null && differsFromDevice(pageStart);
}

// Two tabs opened together on a first visit each write a time before either sees the
// other's. A deletion takes a page and two presses, so it never fits between such a pair.
const SAME_START_MS = 2000;

function differsFromDevice(start: string): boolean {
  try {
    const device = localStorage.getItem(DEVICE_START_KEY);
    return device !== start && !(Math.abs(Number(device) - Number(start)) < SAME_START_MS);
  } catch {
    return false;
  }
}

/** Before a write: drops what was deleted, and dates the tab with the device. */
function claimTab(): void {
  try {
    dropDeleted();
    if (!localStorage.getItem(DEVICE_START_KEY)) localStorage.setItem(DEVICE_START_KEY, String(Date.now()));
    // Read back: a browser may take the write and keep nothing.
    const start = localStorage.getItem(DEVICE_START_KEY);
    if (!start) return;
    if (storedOrKept(TAB_START_KEY) !== start) put(TAB_START_KEY, start);
    pageStart = start;
  } catch {
    // Refused, so there is nothing to compare this tab with.
  }
}

/** Takes away what a deletion in another tab left here. */
export function dropDeleted(): void {
  if (!tabIsStale()) return;
  memory.clear();
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i) ?? "");
    for (const key of keys) if (/^(aru|gyeol)_/.test(key)) sessionStorage.removeItem(key);
  } catch {
    // Nothing of ours is there.
  }
}

/** `sessionStorage` first, then whatever this module had to keep in memory. */
export function sessionGet(key: string): string | null {
  if (tabIsStale()) return null;
  notePage();
  return storedOrKept(key);
}

/** A page that keeps nothing of its own still shows what the device held when it was read. */
function notePage(): void {
  try {
    pageStart ??= storedOrKept(TAB_START_KEY) ?? (localStorage.getItem(DEVICE_START_KEY) || null);
  } catch {
    // Refused: nothing on the page came from there.
  }
}

function storedOrKept(key: string): string | null {
  try {
    const stored = sessionStorage.getItem(key);
    if (stored !== null) return stored;
  } catch {
    // The browser refused the read — a blocked store, or no `sessionStorage` at all.
    // The Map below is the whole reason this function exists.
  }
  return memory.get(key) ?? null;
}

/** Writes to `sessionStorage`, and keeps the value in memory when that throws. */
export function sessionSet(key: string, value: string): void {
  claimTab();
  put(key, value);
}

function put(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
    // The write landed, so anything the Map was holding under this key is stale.
    // `sessionGet` prefers storage and would not have returned it, but a stale copy
    // left behind would outlive the next `sessionRemove` of the real value.
    memory.delete(key);
    return;
  } catch {
    // Quota, or a browser that refuses site storage. On a full quota only the write
    // throws: the read still works and still returns the PREVIOUS value, which
    // `sessionGet` would prefer over the newer one kept below. Drop it; a remove frees
    // space, so it succeeds where the write did not.
    try {
      sessionStorage.removeItem(key);
    } catch {
      // A store that refuses the write refuses this too, and its reads throw as well,
      // so `sessionGet` falls through to the Map anyway.
    }
  }
  memory.set(key, value);
}

/** Removes from both, because a value may be in either. */
export function sessionRemove(key: string): void {
  if (key === TAB_START_KEY) pageStart = null;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing of ours is there to remove; the Map still has to be cleared.
  }
  memory.delete(key);
}

/**
 * Drops every value this module is holding in memory. Called by
 * `clearAllDeviceData` (`lib/device-data.ts`), so "delete my device data" clears the
 * fallback as well as the two browser stores — otherwise a wiped device would go on
 * serving its own survey back to /report for the rest of the tab session.
 */
export function clearSessionFallback(): void {
  pageStart = null;
  memory.clear();
}
