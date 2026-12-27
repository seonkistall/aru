/** The public pages with an address per language: one entry page each, and 5 languages x 8 types. */
import type { Lang } from "./i18n/core";
import { typePath } from "./share-type";
import { TEXTURE_KEYS, type TextureKey } from "./texture-type";

export const TYPE_PAGE_LANGS: readonly Lang[] = ["ko", "en", "ja", "zh", "ar"];

/** The language tag a search engine reads. The Chinese copy is written in simplified characters. */
export const HREFLANG: Record<Lang, string> = { ko: "ko", en: "en", ja: "ja", zh: "zh-Hans", ar: "ar" };

export function typeAlternates(key: TextureKey): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const lang of TYPE_PAGE_LANGS) languages[HREFLANG[lang]] = typePath(lang, key);
  languages["x-default"] = typePath("en", key);
  return languages;
}

export function allTypePages(): { lang: Lang; key: TextureKey }[] {
  return TYPE_PAGE_LANGS.flatMap((lang) => TEXTURE_KEYS.map((key) => ({ lang, key })));
}

/**
 * The entry page of one language. `/` picks its language in the browser, so its title and its
 * link preview can only be English; a post in Korean or Japanese needs an address that is not.
 */
export function langPath(lang: Lang): string {
  return `/t/${lang}`;
}

export function langAlternates(): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const lang of TYPE_PAGE_LANGS) languages[HREFLANG[lang]] = langPath(lang);
  languages["x-default"] = langPath("en");
  return languages;
}

export function langOgImage(lang: Lang): string {
  return `/og/${lang}.jpg`;
}

export function typeOgImage(lang: Lang, key: TextureKey): string {
  return `/og/${lang}-${key}.jpg`;
}
