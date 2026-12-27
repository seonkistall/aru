import { expect, test, type Page } from "@playwright/test";
import { TEXTURE_KEYS } from "@/lib/texture-type";

/**
 * Cycle 39, acquisition. Measured on a production build before this spec
 * existed: `/robots.txt` and `/sitemap.xml` both answered 404, and `/`, `/scan`,
 * `/survey`, `/report`, `/care`, `/checkin`, `/studio`, `/privacy` and
 * `/unsubscribe` all served the root layout's single title, single description,
 * no canonical and no robots tag. A search engine had no statement about the
 * site and no way to tell one page from another.
 *
 * The unit test (`tests/seo-metadata.test.ts`) pins the route table. This pins
 * what a crawler is actually served over HTTP, which is the only thing that
 * matters: a table can be right while a layout is missing.
 *
 * 2026-12 redesign: /log joined the noindex pages, and forty public type pages
 * (/t/<language>/<type>) joined the sitemap. They are the only part of the product with an
 * address per language, so they are the only entries that may claim language alternates.
 * Cycle 127 added their parent, /t/<language>: the address a post in one language links to,
 * because the preview of `/` can only be in English.
 */

const INDEXABLE = ["/", "/scan", "/survey", "/privacy", "/guide/serum-for-combination-skin", "/guide/toner-for-oily-skin"];
const NOINDEX = ["/report", "/care", "/log", "/checkin", "/studio", "/unsubscribe"];

/** Address segment -> the tag a search engine reads. Written out here, not imported: these
 *  are the served addresses, and a rename breaks every link already shared. */
const TYPE_PAGE_TAGS = { ko: "ko", en: "en", ja: "ja", zh: "zh-Hans", ar: "ar" } as const;
const TYPE_PAGES = Object.keys(TYPE_PAGE_TAGS).flatMap((lang) => TEXTURE_KEYS.map((key) => ({ lang, tail: `/${key}`, path: `/t/${lang}/${key}`, image: `/og/${lang}-${key}.jpg` })));
const LANG_PAGES = Object.keys(TYPE_PAGE_TAGS).map((lang) => ({ lang, tail: "", path: `/t/${lang}`, image: `/og/${lang}.jpg` }));
const PAGES_WITH_A_LANGUAGE = [...LANG_PAGES, ...TYPE_PAGES];

/**
 * `/ops`, `/pilot` and `/eval` are internal, and what a crawler is served for them
 * depends on which server started: `proxy.ts` -> `internalAccessDecision()` returns
 * "allow" only when `NODE_ENV !== "production"`. Since cycle 56 the gate runs against
 * `next build` + `next start`, where — with no `INTERNAL_TOOLS_USER` /
 * `INTERNAL_TOOLS_PASSWORD` in the gate's environment, and the gate sets none — the proxy
 * answers 404 with `X-Robots-Tag: noindex, nofollow` before the page renders. Measured
 * against the running gate server on 2026-09-29: `ops_status=404` and
 * `x-robots-tag: noindex, nofollow`.
 *
 * So they are asserted separately, and per server rather than as an either/or: under the
 * `ARU_E2E_SERVER=dev` opt-in the page renders and its own meta tag has to carry the
 * noindex; under the production default the route must not be reachable at all and the
 * header has to carry it. A 401 in the production branch would mean credentials reached
 * the gate's environment, which is why it is not accepted here.
 */
const INTERNAL = ["/ops", "/pilot", "/eval"];
const internalRendersHere = process.env.ARU_E2E_SERVER === "dev";

const ORIGIN = "https://aru-beauty.vercel.app";

/** What every page under /t/<language> has to name: itself, its four siblings and the default. */
const alternatesOf = (tail: string): [string, string][] => [
  ...Object.entries(TYPE_PAGE_TAGS).map(([lang, tag]): [string, string] => [tag, `${ORIGIN}/t/${lang}${tail}`]),
  ["x-default", `${ORIGIN}/t/en${tail}`],
];
/** `<link rel="alternate" hreflang href>` in either attribute order, in HTML or in the sitemap. */
const alternatesIn = (markup: string): [string, string][] =>
  [...markup.matchAll(/<(?:xhtml:)?link [^>]*>/g)]
    .map(([tag]): [string | undefined, string | undefined] => [/hreflang="([^"]+)"/i.exec(tag)?.[1], /href="([^"]+)"/.exec(tag)?.[1]])
    .filter((pair): pair is [string, string] => Boolean(pair[0] && pair[1]));

async function head(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "domcontentloaded" });
  const status = response?.status() ?? 0;
  return {
    status,
    title: await page.title(),
    description: await page.locator('head meta[name="description"]').getAttribute("content"),
    canonical: await page.locator('head link[rel="canonical"]').getAttribute("href"),
    robots: await page.locator('head meta[name="robots"]').getAttribute("content"),
    ogTitle: await page.locator('head meta[property="og:title"]').getAttribute("content"),
    ogImage: await page.locator('head meta[property="og:image"]').getAttribute("content"),
    ogUrl: await page.locator('head meta[property="og:url"]').getAttribute("content"),
  };
}

test("robots.txt allows the site, disallows /api/ and points at the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  const body = await response.text();
  expect(body).toContain("User-Agent: *");
  expect(body).toContain("Allow: /");
  expect(body).toContain("Disallow: /api/");
  expect(body).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  // A Disallow would stop a crawler reading the noindex tag it is meant to obey.
  for (const path of [...NOINDEX, ...INTERNAL]) expect(body).not.toContain(`Disallow: ${path}`);
});

test("sitemap.xml lists the indexable pages and nothing that is noindex", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");
  const body = await response.text();
  const entries = [...body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
  const locations = entries.map((entry) => /<loc>([^<]+)<\/loc>/.exec(entry)?.[1]);
  expect(PAGES_WITH_A_LANGUAGE).toHaveLength(45);
  expect(locations).toEqual([
    ...INDEXABLE.map((path) => (path === "/" ? ORIGIN : `${ORIGIN}${path}`)),
    ...PAGES_WITH_A_LANGUAGE.map(({ path }) => `${ORIGIN}${path}`),
  ]);
  for (const path of [...NOINDEX, ...INTERNAL]) expect(locations).not.toContain(`${ORIGIN}${path}`);
  expect(body).not.toContain("<lastmod>");
  // Everywhere else the language is chosen on the same URL, so no alternate can honestly
  // be claimed there.
  for (const entry of entries.slice(0, INDEXABLE.length)) expect(entry).not.toContain("hreflang");
  for (const [i, { tail, path }] of PAGES_WITH_A_LANGUAGE.entries()) {
    expect(alternatesIn(entries[INDEXABLE.length + i]), path).toEqual(alternatesOf(tail));
  }
});

for (const path of INDEXABLE) {
  test(`${path} is served as indexable, with its own title and canonical`, async ({ page }) => {
    const meta = await head(page, path);
    expect(meta.status).toBe(200);
    expect(meta.robots).toBe("index, follow");
    expect(meta.canonical).toBe(path === "/" ? ORIGIN : `${ORIGIN}${path}`);
    expect(meta.title.length).toBeGreaterThan(8);
    expect(meta.description?.length ?? 0).toBeGreaterThan(30);
    expect(meta.ogTitle).toBe(meta.title);
    expect(meta.ogUrl).toBe(meta.canonical);
    // Absolute, or a messenger scraper cannot fetch it.
    expect(meta.ogImage).toBe(`${ORIGIN}/og.png`);
  });
}

/** Width and height out of a JPEG's frame header. */
function jpegSize(file: Buffer): [number, number] {
  for (let at = 2; at < file.length && file[at] === 0xff; at += 2 + file.readUInt16BE(at + 2)) {
    const marker = file[at + 1];
    // SOF0-SOF15, less the three in that range that are not frame headers.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
  }
  return [0, 0];
}

for (const lang of Object.keys(TYPE_PAGE_TAGS)) {
  test(`the ${lang} entry page and the eight ${lang} type pages are served as indexable, each naming itself and its siblings`, async ({ request }) => {
    for (const { tail, path, image: file } of PAGES_WITH_A_LANGUAGE.filter((page) => page.lang === lang)) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      const meta = (attr: string) => new RegExp(`<meta ${attr} content="([^"]*)"`).exec(html)?.[1];
      expect(meta('name="robots"'), path).toBe("index, follow");
      expect(/<link rel="canonical" href="([^"]*)"/.exec(html)?.[1], path).toBe(`${ORIGIN}${path}`);
      expect(meta('property="og:url"'), path).toBe(`${ORIGIN}${path}`);
      // The preview title leaves the brand to `og:site_name`.
      expect(/<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1], path).toBe(`${meta('property="og:title"')} | ARU`);
      // An alternate that is not returned by the page it names is ignored, so what the page
      // serves has to be the same list the sitemap gives.
      expect(alternatesIn(html), path).toEqual(alternatesOf(tail));
      // Its own picture, in its own language, at the size it declares.
      expect(meta('property="og:image"'), path).toBe(`${ORIGIN}${file}`);
      expect([meta('property="og:image:width"'), meta('property="og:image:height"')], path).toEqual(["1200", "630"]);
      const image = await request.get(file);
      expect(image.status(), path).toBe(200);
      expect(jpegSize(await image.body()), path).toEqual([1200, 630]);
    }
  });
}

test.describe("noindex routes, as served", () => {
  // `/report` client-redirects to `/survey` on a first visit with empty storage,
  // and Next adds the new route's tags to <head> during that navigation, so an
  // in-page read that loses the race sees two `og:url`s. A crawler or a share
  // scraper does not run the script either, so read the served document with
  // JavaScript off.
  test.use({ javaScriptEnabled: false });

  for (const path of NOINDEX) {
    test(`${path} is served noindex but still describes itself for a shared link`, async ({ page }) => {
      const meta = await head(page, path);
      expect(meta.status).toBe(200);
      expect(meta.robots).toBe("noindex, nofollow");
      expect(meta.canonical).toBe(`${ORIGIN}${path}`);
      expect(meta.title.length).toBeGreaterThan(8);
      expect(meta.ogTitle).toBe(meta.title);
      expect(meta.ogImage).toBe(`${ORIGIN}/og.png`);
    });
  }
});

for (const path of INTERNAL) {
  test(`${path} is kept out of a crawler's index the way this server serves it`, async ({ request }) => {
    const response = await request.get(path);
    if (internalRendersHere) {
      expect(response.status()).toBe(200);
      expect(await response.text()).toMatch(/<meta name="robots" content="noindex, nofollow"\s*\/?>/);
      return;
    }
    expect(response.status()).toBe(404);
    expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  });
}

/**
 * Read over plain HTTP rather than in a page: `/report` client-redirects to
 * `/survey` on a first visit with empty storage, which tears the document out
 * from under a locator. The served document is also exactly what a crawler's
 * first fetch gets.
 */
test("no two pages share a title or a description", async ({ request }) => {
  const titles: string[] = [];
  const descriptions: string[] = [];
  // The internal three serve no document in production, where `tests/seo-metadata.test.ts`
  // is what holds their titles and descriptions apart (its own `new Set(...)` checks).
  for (const path of [...INDEXABLE, ...TYPE_PAGES.map((page) => page.path), ...NOINDEX, ...(internalRendersHere ? INTERNAL : [])]) {
    const html = await (await request.get(path)).text();
    titles.push(html.match(/<title[^>]*>([^<]*)<\/title>/)?.[1] ?? "");
    descriptions.push(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "");
  }
  expect(titles.filter((t) => t.length > 8)).toHaveLength(titles.length);
  expect(new Set(titles).size).toBe(titles.length);
  expect(new Set(descriptions).size).toBe(descriptions.length);
});

test("the shared-link preview image is the declared 1200x630 and loads", async ({ request }) => {
  const response = await request.get("/og.png");
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});
