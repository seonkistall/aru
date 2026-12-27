import { expect, test, type Browser, type Page } from "@playwright/test";
import { AXES } from "@/lib/texture-copy";
import { CATEGORIES } from "@/lib/survey-start";
import { textureType } from "@/lib/texture-type";
import { openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * Regression: on `/report` two blocks positioned themselves with the PHYSICAL
 * `left` / `padding-left` / `border-left`, which do not follow `dir=rtl`. Found
 * 2026-09-24 by running /report, /care and /checkin at 360x800 under each of
 * en / ja / zh / ar with a real survey and reading in storage.
 *
 * 1. Picks step — `ProductCompare`'s row-label column is `position: sticky`. Under
 *    Arabic the scroller runs the other way (negative `scrollLeft`), so `left: 0`
 *    never catches it: scrolled to the inline end the column moved 82px and its
 *    right edge landed at 401 on a 360px viewport, i.e. clipped off-screen, taking
 *    the row labels ("Budget band", "Volume", …) with it. Measured before the fix:
 *      ar  stickyBefore L=201 R=319   stickyAfter L=283 R=401
 *      en  stickyBefore L=41  R=179   stickyAfter L=41  R=179   (correct)
 *
 * 2. Routine step — `RoutineHalf`'s numbered rail. `paddingLeft: 40` plus a rail and
 *    step numbers at `left: 13` / `left: -40` kept the numbering on the physical left
 *    while Arabic titles right-align, so each number sat at the far END of its line
 *    at a distance that varied with the title. Measured before the fix (ar):
 *      title L=137 R=319 | index L=41 R=69     (en: title L=81 R=319 | index L=41 R=69)
 *
 * The fix is `inset-inline-start` / `padding-inline-start` / `border-inline-start`
 * and `text-align: start` — CSS Logical Properties and Values Level 1, whose own
 * example spells out the mapping for Arabic.
 *
 * Both are on `/report`, which is the screen the commerce out-links sit on.
 *
 * 2026-12 redesign: the table kept its sticky column. The routine is a two-column list
 * without the dotted rail, so the rail check is gone and the number check stays. The rest of
 * the new report that has a side is held here too: the tab row, the three axis scales (a dot
 * placed on the wrong side names the wrong word), the category row, which is scrolled by
 * script, and the previous/next pair. tests/e2e/rtl-logical-inset.regression-19.spec.ts
 * compares every box on the screen with its mirror image; this file says which side is right.
 */

type Lang = "en" | "ar";

const SURVEY = { type: "복합성", concerns: ["모공"], category: "토너", budget: 999999, avoid: [], feel: { bare: 1, noon: 2, react: 0 } } as const;
const VIEWPORT = { width: 360, height: 800 };

async function openReport(browser: Browser, lang: Lang, survey: object = SURVEY) {
  const context = await browser.newContext({ viewport: VIEWPORT, reducedMotion: "reduce" });
  await context.addInitScript(
    ([l, stored]) => {
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", JSON.stringify(stored));
    },
    [lang, survey] as const,
  );
  const page = await context.newPage();
  await page.goto("/report");
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  await fontsReady(page);
  return { context, page };
}

// Scrolls the compare table to its inline end and reports where the sticky
// row-label column ended up, in viewport coordinates.
async function measureStickyColumn(page: Page) {
  await openReportTab(page, 1);
  // The comparison lives in a collapsed <details>; expanding it is the user action
  // that puts the scrollable table on screen in the first place.
  await page.locator("details:has(table) > summary").click();
  await expect(page.locator("table")).toBeVisible();
  return page.evaluate(() => {
    const el = document.querySelector("table") as HTMLTableElement;
    const scroller = el.parentElement as HTMLElement;
    const label = () => (el.querySelector("tbody th") as HTMLElement).getBoundingClientRect();
    const rtl = getComputedStyle(scroller).direction === "rtl";
    const before = label();
    scroller.scrollLeft = rtl ? -9999 : 9999;
    const after = label();
    return {
      rtl,
      scrolled: Math.abs(scroller.scrollLeft) > 0,
      beforeLeft: Math.round(before.left),
      beforeStart: Math.round(rtl ? document.documentElement.clientWidth - before.right : before.left),
      afterLeft: Math.round(after.left),
      afterRight: Math.round(after.right),
      viewport: document.documentElement.clientWidth,
      textAlign: getComputedStyle(el.querySelector("tbody th") as HTMLElement).textAlign,
    };
  });
}

for (const lang of ["ar", "en"] as const) {
  const rtl = lang === "ar";
  const side = rtl ? "under Arabic" : "in LTR";

  test(`the compare table's row-label column stays pinned and on-screen ${side}`, async ({ browser }) => {
    const { context, page } = await openReport(browser, lang);
    const m = await measureStickyColumn(page);

    expect(m.rtl).toBe(rtl);
    expect(m.scrolled, "the table must actually be scrollable for this to mean anything").toBe(true);
    // The defect: the column travelled with the content instead of sticking.
    expect(m.afterLeft, "the sticky row-label column moved when the table was scrolled").toBe(m.beforeLeft);
    expect(m.beforeStart, "the row labels should start at the page margin").toBe(20);
    // And travelled far enough to leave the screen.
    expect(m.afterLeft).toBeGreaterThanOrEqual(0);
    expect(m.afterRight, "the sticky row-label column was pushed past the viewport").toBeLessThanOrEqual(m.viewport);
    // `text-align: start` computes to the specified keyword, not to a side
    // (CSS Logical Properties L1: "Computed value: specified keyword"), so the
    // assertion is on the keyword itself — a physical `left` here is the defect.
    expect(m.textAlign, "row labels should align to the inline start, not the physical left").toBe("start");

    await context.close();
  });

  test(`routine step numbers sit in front of their step ${side}`, async ({ browser }) => {
    const { context, page } = await openReport(browser, lang);
    await openReportTab(page, 2);
    await expect(page.locator("main ol h3").first()).toBeVisible();
    const rows = await page.locator("main ol > li").evaluateAll((items, ar) =>
      items.map((item) => {
        const painted = (el: Element) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          // The first line of the title: later lines say nothing about where it starts.
          const [first, ...rest] = Array.from(range.getClientRects()).filter((r) => r.width > 0);
          const line = rest.filter((r) => Math.abs(r.top - first.top) < 4);
          return { left: Math.min(first.left, ...line.map((r) => r.left)), right: Math.max(first.right, ...line.map((r) => r.right)) };
        };
        const number = painted(item.querySelector("span") as Element);
        const title = painted(item.querySelector("h3") as Element);
        const box = item.getBoundingClientRect();
        return {
          numberIn: Math.round(ar ? box.right - number.right : number.left - box.left),
          titleIn: Math.round(ar ? box.right - title.right : title.left - box.left),
          numberEnds: Math.round(ar ? box.right - number.left : number.right - box.left),
        };
      }), rtl);

    expect(rows.length, "the routine step needs at least three steps to measure").toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      expect(row.numberIn, "a routine number left the reading start of its row").toBeLessThanOrEqual(1);
      expect(row.numberEnds, "a routine number ran into its title").toBeLessThan(row.titleIn);
      // 28px for the number and 10px between them, whatever the title's length.
      expect(row.titleIn, "a routine title should start one lane in").toBeGreaterThanOrEqual(37);
      expect(row.titleIn).toBeLessThanOrEqual(39);
    }
    await context.close();
  });

  test(`the report's tabs run from the reading start ${side}`, async ({ browser }) => {
    const { context, page } = await openReport(browser, lang);
    const tabs = await page.getByRole("tab").evaluateAll((buttons, ar) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const row = (button.parentElement as HTMLElement).getBoundingClientRect();
        return { from: Math.round(ar ? row.right - box.right : box.left - row.left), to: Math.round(ar ? row.right - box.left : box.right - row.left) };
      }), rtl);
    expect(tabs).toHaveLength(3);
    expect(tabs[0].from, "the first tab should sit at the reading start").toBe(0);
    expect(tabs[1].from - tabs[0].to).toBe(20);
    expect(tabs[2].from - tabs[1].to).toBe(20);
    await context.close();
  });

  test(`each axis scale puts the dot on the side of the word it names ${side}`, async ({ browser }) => {
    const { context, page } = await openReport(browser, lang);
    const { scores } = textureType({ ...SURVEY, concerns: [...SURVEY.concerns] });
    // 0 and 100 would pass on a scale that ignores the score; none of these is near 50 either.
    for (const axis of AXES) expect(Math.abs(scores[axis] - 50), axis).toBeGreaterThan(5);

    const scales = await page.getByTestId("type-axes").locator(":scope > div").evaluateAll((rows, ar) =>
      rows.map((row) => {
        const [track, words] = Array.from(row.querySelectorAll(":scope > div[aria-hidden]")) as HTMLElement[];
        const dot = track.lastElementChild as HTMLElement;
        const [low, high] = Array.from(words.children) as HTMLElement[];
        const t = track.getBoundingClientRect();
        const r = (el: Element) => el.getBoundingClientRect();
        const centre = (r(dot).left + r(dot).right) / 2;
        return {
          width: t.width,
          dot: ar ? t.right - centre : centre - t.left,
          names: row.querySelector("dd")?.textContent,
          low: { text: low.textContent, inset: Math.round(ar ? t.right - r(low).right : r(low).left - t.left) },
          high: { text: high.textContent, inset: Math.round(ar ? r(high).left - t.left : t.right - r(high).right) },
        };
      }), rtl);
    expect(scales).toHaveLength(AXES.length);
    scales.forEach((scale, i) => {
      const axis = AXES[i];
      expect(scale.low.inset, `${axis}: the low word belongs at the reading start`).toBe(0);
      expect(scale.high.inset, `${axis}: the high word belongs at the reading end`).toBe(0);
      expect(scale.names, `${axis}: the word above the scale is not the one the dot is next to`).toBe(scale.dot > scale.width / 2 ? scale.high.text : scale.low.text);
      expect(Math.abs(scale.dot - (scale.width * scores[axis]) / 100), `${axis}: the dot is ${scale.dot}px from the low word on a ${scale.width}px scale, for a score of ${scores[axis]}`).toBeLessThanOrEqual(1);
    });
    await context.close();
  });

  test(`the category row starts at the reading start and scrolls to the pressed chip ${side}`, async ({ browser }) => {
    // The last category: the row has to be scrolled all the way to show it.
    const { context, page } = await openReport(browser, lang, { ...SURVEY, category: CATEGORIES.at(-1) });
    await openReportTab(page, 1);
    const row = page.locator("main").getByRole("group").first();
    await expect(row.getByRole("button").last()).toHaveAttribute("aria-pressed", "true");
    const m = await row.evaluate((el, ar) => {
      const W = document.documentElement.clientWidth;
      const pressed = (el.querySelector('[aria-pressed="true"]') as HTMLElement).getBoundingClientRect();
      const scrolled = el.scrollLeft;
      el.scrollLeft = 0;
      const first = (el.firstElementChild as HTMLElement).getBoundingClientRect();
      const second = (el.children[1] as HTMLElement).getBoundingClientRect();
      return { W, scrolled, pressedLeft: pressed.left, pressedRight: pressed.right, firstIn: Math.round(ar ? W - first.right : first.left), secondIn: Math.round(ar ? W - second.right : second.left) };
    }, rtl);
    expect(Math.abs(m.scrolled), "the row should have been scrolled for its last chip").toBeGreaterThan(50);
    expect(m.pressedLeft, "the pressed category was left off the screen").toBeGreaterThanOrEqual(0);
    expect(m.pressedRight, "the pressed category was left off the screen").toBeLessThanOrEqual(m.W);
    expect(m.firstIn, "the first category should line up with the page margin").toBe(20);
    expect(m.secondIn).toBeGreaterThan(m.firstIn);
    await context.close();
  });

  test(`the way back sits at the reading start and the way on at the end ${side}`, async ({ browser }) => {
    const { context, page } = await openReport(browser, lang);
    await openReportTab(page, 1);
    // The last two buttons on the screen, in reading order.
    const next = page.locator("main button").last();
    const back = page.locator("main button").nth(-2);
    await expect(back).toBeVisible();
    const [b, n] = [(await back.boundingBox())!, (await next.boundingBox())!];
    const inset = (box: { x: number; width: number }, fromStart: boolean) => Math.round(fromStart !== rtl ? box.x : VIEWPORT.width - box.x - box.width);
    expect(inset(b, true), "the back button left the reading start").toBe(20);
    expect(inset(n, false), "the next button left the reading end").toBe(20);
    await next.click();
    await expect(page.getByRole("tab").nth(2)).toHaveAttribute("aria-selected", "true");
    await context.close();
  });
}
