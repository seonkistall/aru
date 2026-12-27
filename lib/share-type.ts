// Links that carry a texture type. The type is a cosmetic preference label and the only
// thing in the address: no answers, no camera levels, nothing about the person.
import type { Lang } from "./i18n/core";
import { axesOf, isTextureKey, type Axis, type TextureKey } from "./texture-type";
import { DEVICE_DATA_KEY } from "./device-data";
import { sessionGet, sessionSet } from "./session-store";

const FALLBACK_ORIGIN = "https://aru-beauty.vercel.app";
/** What a saved image prints, so someone who only sees the picture can find the test. */
export const SITE_HOST = new URL(FALLBACK_ORIGIN).host;

export function typePath(lang: Lang, key: TextureKey): string {
  return `/t/${lang}/${key}`;
}

/**
 * `via=friend` tells the landing page this visit came from someone's share.
 *
 * LINE, where a Japanese link usually travels, opens links in its own browser, and a
 * result saved there is missing from the phone's real one. LINE reads
 * `openExternalBrowser=1` as a request to use the real one; every other app ignores it.
 */
export function typeShareUrl(lang: Lang, key: TextureKey, origin?: string): string {
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : FALLBACK_ORIGIN);
  return `${base}${typePath(lang, key)}?via=friend${lang === "ja" ? "&openExternalBrowser=1" : ""}`;
}

/** The type in a friend's link to this site, or null for any other address. */
export function friendTypeFromLink(href: string, origin: string): TextureKey | null {
  try {
    const url = new URL(href);
    const key = /^\/t\/[a-z]{2}\/([a-z]+)$/.exec(url.pathname)?.[1];
    return url.origin === origin && url.searchParams.get("via") === "friend" && isTextureKey(key) ? key : null;
  } catch {
    return null;
  }
}

export function rememberFriendType(key: TextureKey): void {
  sessionSet(DEVICE_DATA_KEY.friendType, key);
}

export function friendType(): TextureKey | null {
  const stored = sessionGet(DEVICE_DATA_KEY.friendType);
  return isTextureKey(stored) ? stored : null;
}

// ── Sharing a bathroom shelf ────────────────────────────────────────────────
// Which of the six everyday steps two types could buy one of. Someone whose skin gets
// shiny and someone whose skin does not want different creams and sunscreens; tightness
// changes the serum and the cream; a quick-to-react skin wants its own cleanser and toner.
export const SHELF_STEPS = ["클렌저", "토너", "세럼", "크림", "선크림", "마스크팩"] as const;
export type ShelfStep = (typeof SHELF_STEPS)[number];

const OWN_STEPS: Record<Axis, readonly ShelfStep[]> = {
  shine: ["크림", "선크림"],
  thirst: ["세럼", "크림"],
  quick: ["클렌저", "토너"],
};

export function sharedShelf(a: TextureKey, b: TextureKey): { shared: ShelfStep[]; own: ShelfStep[] } {
  const own = new Set<ShelfStep>();
  const [first, second] = [axesOf(a), axesOf(b)];
  for (const axis of ["shine", "thirst", "quick"] as const) {
    if (first[axis] !== second[axis]) OWN_STEPS[axis].forEach((step) => own.add(step));
  }
  return { shared: SHELF_STEPS.filter((step) => !own.has(step)), own: SHELF_STEPS.filter((step) => own.has(step)) };
}
