import type { MetadataRoute } from "next";
import { SEO_ROUTES, absoluteUrl } from "@/lib/seo";
import { typePath } from "@/lib/share-type";
import { allTypePages, langAlternates, langPath, TYPE_PAGE_LANGS, typeAlternates } from "@/lib/type-pages";

/**
 * `/sitemap.xml`, built from the one route table so it cannot list a page that
 * is also `noindex`.
 *
 * No `lastModified`: nothing in the repository records when a page's content
 * last changed, and `new Date()` would stamp every entry with the moment the
 * sitemap was requested, which tells a crawler the whole site changed on every
 * fetch. An absent optional field is honest; a manufactured one is not.
 *
 * `alternates.languages` only on the pages under /t: they are the one part of the product
 * with an address per language. Everywhere else the language is chosen client-side on
 * the same URL, so there is nothing for an alternate to point at.
 */
const absolute = (alternates: Record<string, string>) => ({
  languages: Object.fromEntries(Object.entries(alternates).map(([tag, path]) => [tag, absoluteUrl(path)])),
});

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...SEO_ROUTES.filter((route) => route.index).map((route) => ({ url: absoluteUrl(route.path) })),
    ...TYPE_PAGE_LANGS.map((lang) => ({ url: absoluteUrl(langPath(lang)), alternates: absolute(langAlternates()) })),
    ...allTypePages().map(({ lang, key }) => ({ url: absoluteUrl(typePath(lang, key)), alternates: absolute(typeAlternates(key)) })),
  ];
}
