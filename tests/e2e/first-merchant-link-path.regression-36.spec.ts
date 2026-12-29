import { expect, test, type Locator, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { recommend } from "@/lib/recommend";
import { expectQuizStep, quizAction } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * How far a visitor has to go from `/` to the first link that can earn money. Nobody had
 * measured it before cycle 50, so nobody could tell whether it was getting longer.
 *
 * REDESIGN, 2026-12. The path is new: `/`, five questions, the type, the products tab.
 * Measured at 360x800 on a production build, in all five languages:
 *   8 screens   `/`, five questions on `/survey`, `/report` type step, products step
 *   7 taps      the filled link on `/`; one answer on each of questions 1-3; the one button
 *               on question 4 and on question 5, both answered with nothing; the products tab
 *   0 px of scroll before any of the seven, and 0 px to the first shop link after them
 * The type step carries no shop link, which is what the seventh tap is for.
 *
 * Where each pressed control ends, in px from the top. The screen ends at 800, or at 741
 * where the tab bar starts (`/report`):
 *               entry   answer   button 4   button 5   products tab   first shop link
 *   every lang    744   <= 518.1      728        728            104
 *   ko                                                                         514.7
 *   en                                                                         514.7
 *   ja                                                                         548.4
 *   zh                                                                         497.2
 *   ar                                                                         539.2
 * (`answer` is the bottom of the LAST option of the longest question, so any answer is on
 * the screen, not only the first one, which is the one pressed here.)
 *
 * This is the shortest path and so the shortest card: it names no concern and nothing to
 * avoid. A longer reason and the ingredient warning move the link down, in Japanese past the
 * tab bar (767.2 with every ingredient avoided). That is not held here; the same question on
 * /care, with the longest cards, is `care-first-merchant-link.regression-38.spec.ts`.
 *
 * The old path was 6 taps and 4 screens, with one long form in place of the five questions.
 * Its three required chips are now three questions, and 제품 종류 and 예산 are no longer
 * asked: they are filters on the products step. The budget is still 0 px of scroll, and it
 * is now held at every tap and against the tab bar, which did not exist: a link behind the
 * bar is inside the viewport and cannot be pressed.
 *
 * Everything below this line describes the screens before the redesign.
 *
 * Measured at 360x800, survey-only path:
 *   4 screens   — `/`, `/survey`, `/report` analysis step, `/report` picks step
 *   6 taps      — the landing survey link; one chip per required field (3); submit;
 *                 the "2. 살펴볼 제품 후보" step tab
 *   3 required survey fields — 제품 종류 / 피부 타입 / 예산 (고민 and 피하고 싶은 성분
 *                 are optional and were not touched)
 *   scroll on the picks step until the first merchant link is fully in the viewport:
 *                 0 px in every one of the five locales, after cycle 52's reorder.
 *
 * Which server produced which number, because it was not the same one throughout. Cycle 50
 * measured `ko` and `en` by hand on a production build (`npm run build` + `next start`, per
 * the cycle 50 entry in docs/autopilot-changelog.md): `ko` 0 px (box 738.3→783.3), `en`
 * 153 px (908→953). Cycle 52 measured all five through THIS config, whose `webServer.command`
 * at that commit was `npm run dev`, and four of them were below the fold: `zh` 18.7 px
 * (773.7→818.7), `ja` 84.3 (839.3→884.3), `ar` 145.7 (900.7→945.7), `en` 153 (908→953). The
 * block that moved is the "추천 기준" section, from above the product grid to below it — a
 * DOM-order change with no edit to its copy, its styles or its conditions, and nothing done
 * to which picks are shown or to where `CommerceDisclosure` sits. Above the grid that
 * section plus its margins occupied 150.5 px in ko/zh/ja/ar and 174.5 px in en. After the
 * move the first link's box ends at 636.8 (ko), 672.2 (zh), 737.8 (ja), 782.5 (en) and
 * 799.2 (ar) of the 800 px viewport, so all five need 0 px.
 *
 * Cycle 56 moved this config off `next dev` onto `next build` + `next start`, so cycle 57
 * re-measured all five on the production server the gate now uses. Every figure came back
 * identical to cycle 52's dev figures, digit for digit: box bottoms 636.8 / 672.2 / 737.8 /
 * 782.5 / 799.2 and `marginBelow` 163.2 (ko), 127.8 (zh), 62.2 (ja), 17.5 (en), 0.8 (ar).
 * So the fold geometry this spec pins does not move with the server, and the numbers above
 * are production numbers as well as dev ones.
 *
 * `ar` still has 0.8 px of margin on production, and that is the honest limit of this fix:
 * the next copy edit anywhere above the first card's buy button in `ar` will push it back
 * below the fold, and this spec is what says so. The answer then is another layout move, not
 * a shorter disclosure — the disclosure assertion below is inside the first link's own card
 * precisely so it cannot be the thing that gives way.
 *
 * The budget stays a hard 0 rather than 0 plus slack. `neededScroll <= 0` IS the property
 * "the buy button is on the first screen"; a budget with room in it would pass a link that
 * is partly below the fold, which is the only defect this spec exists to catch, so the
 * brittleness is the product's 0.8 px and not the assertion's. Proved live on the production
 * server by adding 10 px to the `marginBottom` of the section-header row above the grid:
 * the line reporter printed `1 failed` then `4 passed (34.0s)`, with `ar` reporting
 * `Error: ar: the first merchant link needs 9.2px of scroll (box
 * 764.2→809.2), budget 0` while ko/zh/ja/en stayed at 0 (`marginBelow` 153.2 / 117.8 / 52.2
 * / 7.5). The break was reverted and `app/report/page.tsx` compared byte-for-byte after.
 *
 * Measured under both `CommerceDisclosure` states. With `NEXT_PUBLIC_COMMERCE_AFFILIATE=on`
 * every number above is byte-identical: the longer affiliate sentence still wraps to two
 * lines at 11.5px/1.45 in all five locales, so the disclosure block stays 33.3 px tall. That
 * pair was measured under `next dev` in cycle 52. Cycle 57 re-ran this spec with the flag set
 * on the production server and it printed the same geometry, but did NOT establish that the
 * flag reached the browser through a production build, so the affiliate claim rests on the
 * cycle 52 dev measurement.
 *
 * The scan path is the same tail with three more screens and three more taps in front of
 * it (`/scan` intro → ready → result, then its "설문으로 이어가기" hand-off to `/survey`),
 * and it saves NO required field: the scan pre-selects three CONCERN chips, and 고민 is
 * optional, so all three required fields are still empty on arrival. That half is
 * measured in the cycle 50 entry, which rotation has since moved to
 * docs/autopilot-changelog.md; it is not asserted here because
 * the capture button needs a real face and the canvas `captureStream()` shim this repo
 * uses cannot produce one (`tests/e2e/mobile-layout.spec.ts` says the same).
 *
 * No step was cut. The cheap cut the brief looked for — a required field that does not
 * change the picks — does not exist: over the catalogue, varying budget alone changes
 * `recommend()`'s picks in 120 of 320 other-field combinations, skin type in 184 of 320
 * and category in 200 of 200 (`tests/recommend-required-fields.test.ts`).
 *
 * So this spec is a ratchet, not a fix: it fails if a screen, a tap or a required field is
 * ADDED to the path, and it fails if the first merchant link drops further below the fold
 * than it was measured at. It counts actions by driving them, so an extra required chip or
 * an extra step tab breaks it rather than being absorbed.
 */

const LANGS = ["ko", "en", "ja", "zh", "ar"] as const;
type Lang = (typeof LANGS)[number];

const SHOP_LINK = 'a[href^="/api/out"]';

/** Both are measurements, not limits with room in them. A path that needs an eighth tap or
 *  any scrolling is longer than the one that shipped. */
const TAPS = 7;
const SCROLL_BUDGET: Record<Lang, number> = { ko: 0, en: 0, ja: 0, zh: 0, ar: 0 };

/** Where the shop a language is sent to first is. Korean gets Olive Young, everyone else a
 *  web search, which is the only one of the four that can end at a shop near them. */
const FIRST_SHOP: Record<Lang, string> = { ko: "oliveyoung", en: "global-search", ja: "global-search", zh: "global-search", ar: "global-search" };

/** What may stand above the first link. Korean allows both `CommerceDisclosure` states, so
 *  the day the owner sets NEXT_PUBLIC_COMMERCE_AFFILIATE=on this spec does not turn red.
 *  The web search pays nobody in either state, so the others have one. */
const SHOP_SENTENCES = [
  "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
  "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.",
];
const SEARCH_SENTENCE = "웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.";
const allowedSentences = (lang: Lang) => (lang === "ko" ? SHOP_SENTENCES : [tIn(lang, SEARCH_SENTENCE)]);

/** How far the page has to be scrolled before the whole control can be pressed: past the end
 *  of the viewport, or past the tab bar where there is one. */
async function scrollNeeded(control: Locator) {
  await expect(control).toBeVisible();
  return control.evaluate((el) => {
    const round = (n: number) => Math.round(n * 10) / 10;
    const box = el.getBoundingClientRect();
    const bar = document.querySelector("nav.tabbar");
    const floor = bar ? bar.getBoundingClientRect().top : window.innerHeight;
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      top: round(box.top + window.scrollY),
      bottom: round(box.bottom + window.scrollY),
      floor: round(floor),
      needed: round(Math.max(0, box.bottom + window.scrollY - floor)),
      // Nothing lies over the middle of it.
      pressable: top !== null && el.contains(top),
    };
  });
}

for (const lang of LANGS) {
  test(`the path to the first shop link is ${TAPS} taps and no scrolling in ${lang}`, async ({ page }) => {
    await page.addInitScript((l) => { try { localStorage.setItem("aru.lang", l); } catch {} }, lang);
    const screens: string[] = [];
    const taps: string[] = [];

    /** One tap a visitor has to make. Measured first, because `click()` scrolls on its own. */
    const press = async (name: string, control: Locator) => {
      const box = await scrollNeeded(control);
      expect(box.needed, `${lang}: ${name} needs ${box.needed}px of scroll (box ${box.top}→${box.bottom}, screen ends at ${box.floor})`).toBeLessThanOrEqual(SCROLL_BUDGET[lang]);
      expect(box.pressable, `${lang}: something covers ${name}`).toBe(true);
      taps.push(name);
      await control.click();
    };

    await page.goto("/");
    await ready(page, lang);
    screens.push("/");
    // `/scan` is the other entry and it is longer, so this one is the floor.
    await press("/ → /survey", page.getByTestId("hero-quiz"));
    await page.waitForURL("**/survey");

    // The least each question accepts, as many times as there are questions: an answer where
    // the tap itself moves on, the button where it does not. A sixth question shows up as an
    // eighth tap, and a chip that became required as a button that no longer moves on.
    const questions = Number(await page.getByRole("progressbar").getAttribute("aria-valuemax"));
    for (let step = 1; step <= questions; step += 1) {
      await expectQuizStep(page, step);
      screens.push(`/survey ${step}`);
      const answers = page.locator("main").getByRole("group").getByRole("button");
      const last = await scrollNeeded(answers.last());
      expect(last.needed, `${lang}: the last answer to question ${step} ends at ${last.bottom}, screen ends at ${last.floor}`).toBe(0);
      const button = quizAction(page);
      await press(`question ${step}`, (await button.count()) ? button : answers.first());
    }
    await page.waitForURL("**/report");
    await expect(page.getByTestId("type-reveal")).toBeVisible();
    screens.push("/report type");

    expect(await page.locator(SHOP_LINK).count(), "the type step should hold no shop link").toBe(0);
    // The button under the type goes to the same step, and most visitors will use that one.
    const forward = await scrollNeeded(page.getByTestId("type-reveal").getByRole("button", { name: tIn(lang, "나에게 맞는 제품 보기") }));
    expect(forward.needed, `${lang}: the button to the products ends at ${forward.bottom}, screen ends at ${forward.floor}`).toBe(0);

    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(3);
    await press("products tab", tabs.nth(1));
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    const link = page.locator(SHOP_LINK).first();
    await expect(link).toBeVisible();
    await fontsReady(page);
    screens.push("/report products");

    const shop = await scrollNeeded(link);
    // Printed on every run, not only on failure: the measured path is the deliverable
    // here, and a number nobody can see again has to be re-derived by hand next time.
    console.log(
      `[path] ${lang}: screens=${screens.length} taps=${taps.length} firstLinkBox=${shop.top}->${shop.bottom} ` +
        `screenEnd=${shop.floor} scrollNeeded=${shop.needed} marginBelow=${Math.round((shop.floor - shop.bottom) * 10) / 10} taps=[${taps.join(" | ")}]`,
    );
    expect(taps, `taps from / to the first shop link: ${taps.join(" | ")}`).toHaveLength(TAPS);
    expect(screens, "screens from / to the first shop link").toHaveLength(8);
    expect(
      shop.needed,
      `${lang}: the first shop link needs ${shop.needed}px of scroll (box ${shop.top}→${shop.bottom}, screen ends at ${shop.floor}), budget ${SCROLL_BUDGET[lang]}`,
    ).toBeLessThanOrEqual(SCROLL_BUDGET[lang]);
    expect(shop.pressable, `${lang}: something covers the first shop link`).toBe(true);
    expect(shop.floor, "the tab bar is what the link has to clear").toBeLessThan(800);

    // One card per pick and one shop link per card, at most three. The disclosure is a legal requirement
    // and travels with the link, so the ratchet is not allowed to be satisfied by deleting it
    // or by moving it away from the link to win the pixels this spec counts: it is the line
    // directly above each link, which is where 공정위's 심사지침 wants it.
    const picks = recommend(JSON.parse((await page.evaluate(() => sessionStorage.getItem("gyeol_survey")))!), null).picks.length;
    expect(picks).toBeGreaterThan(0);
    expect(picks).toBeLessThanOrEqual(3);
    const cards = page.getByTestId("product-card");
    await expect(cards).toHaveCount(picks);
    await expect(page.locator(SHOP_LINK)).toHaveCount(picks);
    for (let i = 0; i < picks; i += 1) {
      const shopLink = cards.nth(i).locator(SHOP_LINK);
      await expect(shopLink).toHaveCount(1);
      const href = new URL((await shopLink.getAttribute("href"))!, "http://aru.test");
      expect(href.searchParams.get("merchant"), `${lang}: first shop on card ${i + 1}`).toBe(FIRST_SHOP[lang]);
      expect(href.searchParams.get("placement")).toBe("report_product");
      // The web search is worded for these three; "buy" serves everyone else.
      expect(href.searchParams.get("lang"), `${lang}: the language sent along`).toBe(["ja", "zh", "ar"].includes(lang) ? lang : null);
      const above = await shopLink.evaluate((el) => ({ tag: el.previousElementSibling?.tagName, text: el.previousElementSibling?.textContent }));
      expect(above.tag, `${lang}: the line above the shop link on card ${i + 1}`).toBe("P");
      expect(allowedSentences(lang), `${lang}: the sentence above the shop link on card ${i + 1}`).toContain(above.text);
    }
    // And the first one is on the screen together with its link.
    await expect(cards.first().getByText((await link.evaluate((el) => el.previousElementSibling!.textContent))!, { exact: true })).toBeInViewport({ ratio: 1 });
  });
}

/** The page in the chosen language, with nothing about to move: the ja, zh and ar
 *  dictionaries arrive over the network and the first paint is English. */
async function ready(page: Page, lang: Lang) {
  await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
  await expect(page.locator("body")).not.toHaveAttribute("inert", /.*/);
  await fontsReady(page);
}
