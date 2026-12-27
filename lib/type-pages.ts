/** The public type pages: 5 languages x 8 types, one address each. */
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

export function typeOgImage(lang: Lang, key: TextureKey): string {
  return `/og/${lang}-${key}.jpg`;
}
