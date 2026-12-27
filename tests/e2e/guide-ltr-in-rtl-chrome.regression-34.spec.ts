import { expect, test } from "@playwright/test";
import { fontsReady } from "./support/fonts";

/**
 * Regression: the two guide pages (`app/guide/*`) are English by design, but they
 * render inside `LanguageProvider`, which writes
 * `document.documentElement.lang`/`dir` from the visitor's SAVED language
 * (`lib/i18n.tsx`). So the chrome could contradict the body it wrapped, and did.
 *
 * Measured on a production build at 360x800 before the fix, as viewport
 * x-coordinates on `/guide/serum-for-combination-skin`. Saved `ar`
 * (`html[dir=rtl]` around Latin prose):
 *
 * - the `<ul>`'s `padding-inline-start: 18px` resolved as `padding-right`, so the
 *   English list lost its indent: the first `<li>` box started at x **20**, the
 *   same x as the sibling paragraph above it, against **38** under `en`;
 * - every prose line right-aligned: the `<dd>` "Breakouts, Redness, Pores, Oil"
 *   ran **148.7…325** against **35…211.3** under `en`, and both `h1` lines ended
 *   flush at **340** (starting **190.83** / **108.98**) against **20…169.17** /
 *   **20…251.02**;
 * - the primary CTA's `→` crossed to the wrong side of its own label: the glyph
 *   sat at **41.83…61.92** and the `T` of "Take" at **67.44…79.31**, i.e. the
 *   arrow rendered BEFORE the words, against **298.08** / **41.83** under `en`;
 * - the closing "Another guide: <link>" sentence reversed its two runs — label
 *   **142.44…231.3**, link **231.3…340** — against label **20…108.86**, link
 *   **108.86…217.56**.
 *
 * Saved `ko` was a second, quieter case of the same shape. `html[lang="ko"]` is
 * the one locale `app/globals.css` does NOT hand `--font-display:
 * var(--font-sans)`, so the Korean hand-drawn display face and its 1.1 leading
 * landed on an English `h1`: the serum heading was **36.7**px tall and fitted on
 * one line where `en` needs **73.41** and two. The stylesheet's own comment asks
 * for the opposite ("Keep the hand-drawn display face Korean-only").
 *
 * Nothing overflowed in either case — `scrollWidth` was **360** against a
 * `clientWidth` of **360** under all five saved languages, before and after.
 *
 * The fix is `lang="en" dir="ltr"` plus `data-guide-root` on the guide's own
 * root `<main>`, and one companion rule in `app/globals.css`, because the font
 * and leading rules are anchored to `html[lang]` and no attribute on an inner
 * element can reach them.
 *
 * What this spec asserts is the invariant rather than the numbers: the guide's
 * measured geometry, as the 19-field snapshot below, is IDENTICAL under every
 * saved language. The before/after comes from a separate 23-field probe run
 * against a production build, not from this snapshot: before the fix `ar`
 * differed from `en` in 9 of those 23 fields on both pages and `ko` in 6 (serum)
 * / 2 (toner); after, 0. `ja` and `zh` differed in 0 fields even
 * before — they get the same `--font-display` override as `en` — so for those
 * two the defect was `html[lang]` misdescribing Latin text and nothing visual,
 * which is why the `lang` case below is a separate assertion and not folded
 * into the geometry.
 *
 * Deliberately NOT changed, and measured rather than assumed: the cycle-42
 * language hold. With the `ar` dictionary chunk delayed 4000ms and `aru.lang`
 * already `ar`, `<body>` goes `inert` **133**ms in, the scan CTA is visible at
 * opacity **0.55**, `elementFromPoint` at its centre (180, 540.2) returns
 * `HTML`, and a real mouse click there does not navigate. That window is real
 * but it cannot reach the visitor these pages exist for: a searcher arriving
 * from Google has no saved language, `defaultLang()` returns `en`, and the same
 * delayed-chunk probe with no `aru.lang` set saw `inert` **never** over 6093ms
 * of polling. Recorded as a finding, not fixed here — the hold lives in
 * `lib/i18n.tsx` and narrowing it is not this spec's subject.
 *
 * 2026-12 redesign. The hand-drawn Korean face, `data-guide-root` and its companion rule
 * are gone; the stylesheet now changes the face, the heading sizes and the line breaking
 * for ja, zh and ar from `html[lang]`, and `app/guide/guide-view.tsx` states the English
 * values inline on its own root. So the font case below moved from ko to ja, whose chrome
 * does get another face. The calls to action lost their arrow on purpose (the shared arrow
 * icon mirrors itself under `html[dir=rtl]`), so the arrow order check became the order of
 * a product row and of a fact row. The per-language comparison no longer samples 19
 * fields: it reads the box, the type and the transform of every element in the guide.
 */

const VIEWPORT = { width: 360, height: 800 };
const PATHS = ["/guide/serum-for-combination-skin", "/guide/toner-for-oily-skin"];
const LANGS = ["en", "ko", "ja", "zh", "ar"] as const;

async function open(browser: import("@playwright/test").Browser, lang: string, path: string) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  await context.addInitScript((l) => {
    try {
      localStorage.setItem("aru.lang", l as string);
    } catch {
      /* private mode — the in-memory fallback keeps the session working */
    }
  }, lang);
  const page = await context.newPage();
  await page.goto(path);
  // Wait for the chrome to actually reach the saved language, so an `ar` case
  // cannot pass by still being in the English interval.
  const wanted = lang === "zh" ? "zh-CN" : lang;
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 })
    .toBe(wanted);
  await fontsReady(page);
  return { context, page };
}

/** The pieces whose order or side is asserted by name below. */
async function snapshot(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: round(r.x), right: round(r.right), w: round(r.width), h: round(r.height) };
    };
    const lines = (el: Element | null) => {
      if (!el) return null;
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()]
        .filter((r) => r.width > 1)
        .map((r) => ({ x: round(r.x), right: round(r.right) }));
    };

    const main = document.querySelector("main");
    const h1 = document.querySelector("h1");
    const ul = document.querySelector("main ul");
    const li = document.querySelector("main ul li");
    const row = document.querySelector("[data-guide-row]");
    const crossLink = document.querySelector("[data-guide-cross-link]");
    const style = (el: Element | null, prop: string) =>
      el ? getComputedStyle(el).getPropertyValue(prop) : null;

    return {
      chromeFontFamily: style(document.body, "font-family"),
      mainDirection: style(main, "direction"),
      h1FontFamily: style(h1, "font-family"),
      h1LineHeight: style(h1, "line-height"),
      h1Box: box(h1),
      h1Lines: lines(h1),
      ulPaddingLeft: style(ul, "padding-left"),
      ulPaddingRight: style(ul, "padding-right"),
      ulBox: box(ul),
      liBox: box(li),
      liDirection: style(li, "direction"),
      rowPicture: box(row?.querySelector("img") ?? null),
      rowName: lines(row?.querySelector("h3") ?? null),
      factLabel: lines(row?.querySelector("dt") ?? null),
      factValue: lines(row?.querySelector("dd") ?? null),
      crossLinkBox: box(crossLink),
      crossLinkSentenceLines: lines(crossLink?.parentElement ?? null),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
}

/**
 * One line per element of the guide: where it is, how its text runs and how it is set.
 * The chrome is left out, and `y` is measured from the guide's own top, because
 * `html[lang]`/`html[dir]` and the header are SUPPOSED to differ per locale. `transform`
 * is here because a mirrored icon keeps its box.
 */
async function everyElement(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const top = main.getBoundingClientRect().y;
    const round = (n: number) => Math.round(n * 100) / 100;
    const props = ["direction", "text-align", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "word-break", "line-break", "transform"];
    return [main, ...main.querySelectorAll("*")].map((el, i) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return [
        `${i} <${el.tagName.toLowerCase()}> ${(el.textContent ?? "").slice(0, 24)}`,
        [r.x, r.y - top, r.width, r.height].map(round).join(","),
        ...props.map((prop) => `${prop}: ${style.getPropertyValue(prop)}`),
      ].join(" | ");
    });
  });
}

for (const path of PATHS) {
  test.describe(path, () => {
    test("lays out left-to-right inside an RTL chrome", async ({ browser }) => {
      const { context, page } = await open(browser, "ar", path);

      // The condition is real: the chrome IS right-to-left. Without this the
      // rest could pass by never having entered RTL at all.
      expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ar");

      const s = await snapshot(page);

      // Direction and alignment, on the body and on the list item that inherits it.
      expect(s.mainDirection).toBe("ltr");
      expect(s.liDirection).toBe("ltr");

      // The 18px list indent is on the reading START, i.e. the left. Before the
      // fix this read paddingLeft 0px / paddingRight 18px and liBox.x === ulBox.x.
      expect(s.ulPaddingLeft).toBe("18px");
      expect(s.ulPaddingRight).toBe("0px");
      expect(s.liBox!.x - s.ulBox!.x).toBe(18);

      // English prose starts at the left edge of the container, not the right.
      for (const line of s.h1Lines!) expect(line.x).toBe(s.ulBox!.x);

      // A product row reads picture then name, and a fact reads its label then its value.
      expect(s.rowName![0].x).toBeGreaterThanOrEqual(s.rowPicture!.right);
      expect(s.factValue![0].x).toBeGreaterThanOrEqual(s.factLabel![0].right);

      // "Another guide: <link>" keeps its two runs in reading order.
      expect(s.crossLinkSentenceLines![0].x).toBeLessThan(s.crossLinkBox!.x);

      // Still no sideways scroll, which was already true before the fix.
      expect(s.scrollWidth).toBe(s.clientWidth);

      await context.close();
    });

    test("keeps its English type under a chrome that sets another face", async ({ browser }) => {
      // app/globals.css hands ja, zh and ar their own --font-sans and heading metrics.
      // Compared against `en` rather than against a font name, because the token is what
      // the rule sets.
      const ja = await open(browser, "ja", path);
      const jaSnap = await snapshot(ja.page);
      await ja.context.close();

      const en = await open(browser, "en", path);
      const enSnap = await snapshot(en.page);
      await en.context.close();

      // The condition is real: the chrome around the guide did change face.
      expect(jaSnap.chromeFontFamily).not.toBe(enSnap.chromeFontFamily);

      expect(jaSnap.h1FontFamily).toBe(enSnap.h1FontFamily);
      expect(jaSnap.h1LineHeight).toBe(enSnap.h1LineHeight);
      expect(jaSnap.h1Box).toEqual(enSnap.h1Box);
    });

    test("measures the same under every saved language", async ({ browser }) => {
      const elements: Record<string, string[]> = {};
      for (const lang of LANGS) {
        const { context, page } = await open(browser, lang, path);
        elements[lang] = await everyElement(page);
        await context.close();
      }
      expect(elements.en.length).toBeGreaterThan(100);
      for (const lang of LANGS) {
        if (lang === "en") continue;
        expect(elements[lang], `saved language ${lang}`).toHaveLength(elements.en.length);
        const moved = elements[lang].flatMap((line, i) => (line === elements.en[i] ? [] : [`${lang}: ${line}\n  en: ${elements.en[i]}`]));
        expect(moved, `saved language ${lang} must lay out like en`).toEqual([]);
      }
    });

    test("declares its own language on its own root", async ({ browser }) => {
      // The semantic half. `ja`/`zh` showed no geometry difference at all, so
      // without this the only defect they had would go unpinned: a document
      // whose lang says Japanese wrapping an English page.
      const { context, page } = await open(browser, "ja", path);
      const root = await page.evaluate(() => {
        const main = document.querySelector("main");
        return { lang: main?.getAttribute("lang"), dir: main?.getAttribute("dir") };
      });
      expect(root).toEqual({ lang: "en", dir: "ltr" });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
      await context.close();
    });
  });
}
