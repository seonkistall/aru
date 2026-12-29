import { expect, test } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { recommend, type Survey } from "@/lib/recommend";
import { openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * REDESIGN, 2026-12. `/care` now opens on one block per product: picture, names, the reason,
 * the disclosure, one shop button, and the other shops behind a toggle. The guard is the
 * same and one step stricter: the first shop button has to be on the first 360x800 screen
 * AND above the tab bar, whose top edge is at 741. Behind the bar it is inside the viewport
 * and cannot be pressed.
 *
 * What is above the button now depends on the answers (a two-line type name, a long reason,
 * the ingredient warning, the link to the consultations), so one survey no longer stands for
 * the page. Three do. They come from laying out every distinct first card that the quiz and
 * the two filters on the products step can produce (every feel answer, up to two concerns,
 * nothing, one or all seven things to avoid) in all five languages. Bottom edge of the first
 * shop button in px, on the production build of 2026-12-27; it has to be 741 or less:
 *
 *        an ordinary     the longest first     the longest after the
 *        survey          card of the quiz      category and price chips
 *   ko   589.9           627.9                 676
 *   en   634.7           727.6                 801.5   behind the bar, all 56px of it
 *   ja   669.1           707.1                 755.2   14px of it behind the bar
 *   zh   594             632                   656
 *   ar   644.5           658.5                 711
 *
 * The two that miss were a defect and not a budget, so the budget stays at 0 for every row.
 * The picture's height was chosen from two of the reasons a card runs long. It is now
 * whatever the words leave (`firstPictureHeight`), and every row ends at 729 or above.
 *
 * The last two tests come in the way visitors do, from a scrolled /report, because all of
 * the above assumes that /care opens at its top. On the same build it did not: it opened as
 * far down as /report had been scrolled, with its heading and first shop above the screen.
 * Next.js measures the new page once, while /care still shows its empty one-viewport
 * `<main>`. The document is so short in that instant that its top counts as visible, so
 * Next.js leaves the scroll position alone, and the products then came in under it.
 * `app/components/open-at-top.tsx` is what they hold.
 *
 * Everything below this line describes the page before the redesign.
 *
 * `/care` is ARU's SECOND commerce surface — `/report`'s routine step sends people here
 * with "제품과 상담 정보 보기", and the nav reaches it from every page. Cycle 52 put
 * `/report`'s first merchant link above the fold in all five locales and pinned it
 * (`first-merchant-link-path.regression-36.spec.ts`); `/care` had never been measured at
 * all, so nobody could tell whether its buy button was on the first screen or whether a
 * copy edit had pushed it off.
 *
 * Measured 2026-09-29 (cycle 53) at 360x800 under `playwright.mobile.config.ts`, whose
 * `webServer.command` at that commit was `npm run dev`, with a valid survey in session
 * storage, the same method as regression-36 (box in document coordinates, smallest scroll
 * that brings the whole box into view, margin below):
 *
 *   ko  517.7→576.1   0 px of scroll   223.9 px of margin below
 *   zh  494.5→552.9   0 px            247.1 px
 *   ar  577.1→635.6   0 px            164.4 px
 *   ja  581.5→639.9   0 px            160.1 px
 *   en  603.3→661.8   0 px            138.3 px
 *
 * Cycle 56 moved that config off `next dev` onto `next build` + `next start`, so cycle 57
 * re-measured all five on the production server the gate now uses. Every box and every
 * margin above came back identical, digit for digit, and `scrollNeeded` stayed 0 in all
 * five — so these are production numbers as well as dev ones, and nothing about `/care`'s
 * fold depends on which server serves it.
 *
 * So NOTHING was changed: no locale needed scroll and no layout-only move was called
 * for. `/care` is shorter above its first link than `/report` was because the link sits
 * in the first product row of the first section, with only the eyebrow, `FlowSteps`, the
 * title, the lead paragraph, the section head, the compare-intro row and the disclosure
 * above it — 463.3 px of blocks in `en`, against `/report`'s 737.5 after its reorder.
 *
 * The budget is 0 px of scroll, and `en` is the tightest locale with 138.3 px to spare —
 * 17x the margin `ar` has on `/report` (0.8 px), which is why this spec can afford a
 * hard zero without being a tripwire for a font-metric change. What it does catch is a
 * new block above that button, or copy that grows by more than ~138 px in `en`.
 *
 * Both `CommerceDisclosure` states were measured under `next dev` in cycle 53 and every
 * number above is identical with `NEXT_PUBLIC_COMMERCE_AFFILIATE=on`: the disclosure block
 * is 33.3 px in all five locales either way, because the longer affiliate sentence still
 * wraps to two lines. Cycle 57 re-ran this spec with the flag set on the production server
 * and it printed the same geometry, but did NOT establish that the flag reached the browser
 * through a production build, so the affiliate claim rests on the cycle 53 dev measurement.
 * The disclosure assertion below matches BOTH sentences per locale, so the day the owner
 * flips that flag this spec does not turn red.
 *
 * Unlike `/report`, `/care`'s merchant links are `<button>`s that call `window.open`
 * rather than `a[href^="/api/out"]` anchors, so they are located through the merchant
 * panel `/care` builds for each pick (`care-merchants-<sku id>`). The disclosure sits
 * once per SECTION, above all three product rows, rather than once per card — that is
 * where `/care` puts it and this spec asserts it stays above the first link, not that it
 * moves next to each one.
 */

const LANGS = ["ko", "en", "ja", "zh", "ar"] as const;
type Lang = (typeof LANGS)[number];

const EVERY_AVOID: Survey["avoid"] = ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"];

const SURVEYS: { name: string; survey: Survey & { feel?: { bare: number; noon: number; react: number } } }[] = [
  { name: "an ordinary survey", survey: { type: "복합성", concerns: ["모공", "유분"], budget: 25000, avoid: [], category: "토너" } },
  {
    // Chosen in English, where it comes closest to the bar. Japanese comes to 717.2 and
    // Arabic to 697 with other answers, and both still clear it.
    name: "the longest first card the quiz leads to",
    survey: { type: "민감성", concerns: ["붉은기", "트러블"], budget: 999999, avoid: EVERY_AVOID, category: "크림", feel: { bare: 0, noon: 0, react: 2 } },
  },
  {
    name: "the longest first card after the category and price chips",
    survey: { type: "민감성", concerns: ["트러블"], budget: 19000, avoid: ["알코올"], category: "아이크림", feel: { bare: 0, noon: 0, react: 2 } },
  },
];

/** Korean gets Olive Young first, everyone else the web search (lib/shop-link.ts). */
const FIRST_SHOP: Record<Lang, string> = { ko: "oliveyoung", en: "global-search", ja: "global-search", zh: "global-search", ar: "global-search" };

// Korean allows both disclosure states, so flipping NEXT_PUBLIC_COMMERCE_AFFILIATE cannot
// turn this red. The web search pays nobody in either state, so the others have one.
const SHOP_SENTENCES = [
  "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
  "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.",
];
const SEARCH_SENTENCE = "웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.";

const PANEL = '[id^="care-merchants-"]';

for (const { name, survey } of SURVEYS) {
  for (const lang of LANGS) {
    test(`the first shop button on /care is on the first screen in ${lang}: ${name}`, async ({ page }) => {
      await page.addInitScript(([l, s]) => {
        try {
          localStorage.setItem("aru.lang", l);
          sessionStorage.setItem("gyeol_survey", s);
        } catch {}
        // The buttons call window.open. Record the argument instead, so no shop is reached.
        const opened: string[] = [];
        (window as unknown as { __aruOpened: string[] }).__aruOpened = opened;
        window.open = ((url?: string | URL) => {
          opened.push(String(url));
          return null;
        }) as typeof window.open;
      }, [lang, JSON.stringify(survey)] as const);
      await page.goto("/care");
      // The ja, zh and ar dictionaries arrive over the network and the first paint is English.
      await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
      await expect(page.locator("body")).not.toHaveAttribute("inert", /.*/);
      const button = page.locator(PANEL).first().getByRole("button").first();
      await expect(button).toBeVisible();
      await fontsReady(page);

      const g = await button.evaluate((el) => {
        const round = (n: number) => Math.round(n * 10) / 10;
        const box = el.getBoundingClientRect();
        const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        const above = el.previousElementSibling;
        return {
          scrollY: window.scrollY,
          innerHeight: window.innerHeight,
          top: round(box.top),
          bottom: round(box.bottom),
          tabBar: round(document.querySelector("nav.tabbar")!.getBoundingClientRect().top),
          pressable: middle !== null && el.contains(middle),
          above: above && { tag: above.tagName, text: above.textContent },
        };
      });
      const margin = Math.round((g.tabBar - g.bottom) * 10) / 10;
      // Printed on every run, not only on failure: the measurement is the deliverable, and
      // a number nobody can read back has to be re-derived by hand next cycle.
      console.log(`[care-fold] ${lang}: firstButtonBox=${g.top}->${g.bottom} tabBar=${g.tabBar} margin=${margin} (${name})`);

      // One panel per pick, and a shut panel shows one shop. A change that hid the first
      // shop or opened the panel by default fails here and not in the geometry below.
      const panels = page.locator(PANEL);
      await expect(panels).toHaveCount(recommend(survey, null).picks.length);
      for (const panel of await panels.all()) await expect(panel.getByRole("button")).toHaveCount(1);

      // The room must not be won by deleting the disclosure or moving it below the button.
      expect(g.above?.tag, "the line directly above the first shop button").toBe("P");
      expect(lang === "ko" ? SHOP_SENTENCES : [tIn(lang, SEARCH_SENTENCE)]).toContain(g.above?.text);

      expect([g.scrollY, g.innerHeight]).toEqual([0, 800]);
      expect(
        margin,
        `${lang}: the first shop button ends at ${g.bottom} and the tab bar starts at ${g.tabBar}, so ${-margin}px of it cannot be seen without scrolling`,
      ).toBeGreaterThanOrEqual(0);
      expect(g.pressable, "something covers the first shop button").toBe(true);

      await button.click();
      const opened = await page.evaluate(() => (window as unknown as { __aruOpened: string[] }).__aruOpened);
      expect(opened).toHaveLength(1);
      const shop = new URL(opened[0], "http://aru.test").searchParams;
      expect(shop.get("merchant"), `${lang}: the first shop`).toBe(FIRST_SHOP[lang]);
      // The web search is worded for these three; "buy" serves everyone else.
      expect(shop.get("lang"), `${lang}: the language sent along`).toBe(["ja", "zh", "ar"].includes(lang) ? lang : null);
    });
  }
}

// The two ways from the report to /care, each pressed where a visitor finds it: the tab bar
// from the end of the products, and the link under the routine.
const ENTRANCES = [
  { name: "the tab bar, from the end of the products", step: 1, entrance: 'nav.tabbar a[href="/care"]' },
  { name: "the link under the routine", step: 2, entrance: 'main a[href="/care"]' },
] as const;

for (const { name, step, entrance } of ENTRANCES) {
  test(`/care opens at its top, with the first shop button on the screen, from ${name}`, async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem("aru.lang", "en");
      if (!sessionStorage.getItem("gyeol_survey")) sessionStorage.setItem("gyeol_survey", s);
    }, JSON.stringify(SURVEYS[0].survey));
    await page.goto("/report");
    await openReportTab(page, step);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY), "the report is long enough to scroll").toBeGreaterThan(400);

    await page.locator(entrance).click();
    await page.waitForURL("**/care");
    const button = page.locator(PANEL).first().getByRole("button").first();
    await expect(button).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY), "/care opened part of the way down").toBe(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(button).toBeInViewport({ ratio: 1 });
  });
}
