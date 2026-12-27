/**
 * Translation on the server, for the public type pages.
 *
 * `t()` reads one module-level current language, which is right for a browser tab and
 * wrong for a server that renders five languages at once. This reads the dictionary it is
 * told to. Import it from server components only: it pulls in all four dictionaries, and
 * the browser loads them one at a time on purpose (lib/i18n/core.ts).
 */
import { AR } from "./ar";
import type { Lang } from "./core";
import { EN } from "./en";
import { JA } from "./ja";
import { ZH } from "./zh";

const DICTS: Record<Exclude<Lang, "ko">, Record<string, string>> = { en: EN, ja: JA, zh: ZH, ar: AR };

export function tIn(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const text = lang === "ko" ? key : (DICTS[lang][key] ?? key);
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}
