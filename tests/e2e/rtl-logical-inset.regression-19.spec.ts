import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectQuizStep } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * Regression: the second half of the RTL sweep. Cycle 34 measured `/report`,
 * `/care` and `/checkin`; this covers `/` (landing), `/survey`, `/scan` (the
 * pre-camera `init` screen — this container has no camera), `/studio`,
 * `/privacy` and `/unsubscribe` at 360x800 under en / ja / zh / ar.
 *
 * Four blocks positioned or aligned themselves with a PHYSICAL keyword, which
 * does not follow `dir=rtl`. Measured on the unchanged code at 360x800, `ar`,
 * as viewport x-coordinates:
 *
 * 1. `/privacy` — `outlineBtn` / `dangerBtn` carried `textAlign: "left"`. All
 *    seven of the page's non-centred buttons put their Arabic label against the
 *    reading END of a 282px-wide button. Content box runs 54…306; before the fix
 *    the labels ran 54…198, 54…242, 54…160, 54…218, 54…181, 54…280 and 87…306.
 * 2. `/` — `HowCard`'s text column carried `textAlign: "left"`, so in a 38…240
 *    box the Arabic title ended at 161 / 194 / 172 instead of at 240.
 * 3. `/` — `HowCard`'s mascot carried `marginLeft: -6`, which in RTL lands on the
 *    side away from the step number. The 6px/12px gutters swapped: number→mascot
 *    was 12 in `ar` against 6 in `en`, mascot→text 6 against 12.
 * 4. `/scan` `phase === "init"` — the three-line intro list carried
 *    `textAlign: "left"`; in a 62…273 box every Arabic line started at 62.
 * 5. `FlowSteps`' hairline divider carried `marginRight: 2`, so its 7px/9px
 *    gutters were mirrored: in `ar` home→divider read 9 and divider→step 7.
 *
 * The fix is `text-align: start` / `margin-inline-start` / `margin-inline-end`.
 * CSS Logical Properties and Values Level 1 spells the mapping out on an Arabic
 * example: `text-align: start; /* left in latin, right in arabic *​/` and
 * `margin-inline-start: 0px; /* margin-left in latin, margin-right in arabic *​/`.
 *
 * Deliberately NOT touched, and asserted nowhere here: everything drawn over the
 * camera image in `app/scan/guide.tsx`. Those are physical positions on a photo
 * of a face — mirroring them would put "왼볼" on the right cheek. The same spec
 * section says so: "the drop shadows on buttons on a page must remain consistent
 * throughout, so their offset will be chosen based on visual considerations and
 * physical directions, and not vary by writing system."
 *
 * 2026-12 redesign: the how-it-works cards, the mascots and FlowSteps are gone, and
 * /privacy's buttons shrank to their label, so none of the five numbers above can be read
 * any more. All five had one symptom: a block whose Arabic position is not the mirror image
 * of its left-to-right one. The first half of this file measures that symptom directly, for
 * every box and every line of text on every visitor screen: it reads the Arabic page, turns
 * the same page to `dir=ltr` and compares. The second half reads one side of the screens
 * where the side carries meaning (progress, weeks, icon rows), because two wrong sides also
 * mirror each other.
 */

const VIEWPORT = { width: 360, height: 800 };
const DAY = 864e5;
type Lang = "en" | "ar";
type Store = Record<string, unknown>;

const SURVEY = { type: "복합성", concerns: ["모공", "트러블"], category: "세럼", budget: 999999, avoid: ["향료"], feel: { bare: 1, noon: 3, react: 1 } };
const READS = {
  oil: { value: "유분 많음", level: 2, calm: false },
  pores: { value: "결 약간 보임", level: 1, calm: false },
  redness: { value: "붉은기 약간", level: 1, calm: false },
  overall: { value: "균형 관리 필요", level: 2, calm: false },
  headline: "T존 유분과 피부결을 함께 볼게요",
  narrative: "T존 유분감이 비교적 뚜렷해요.",
  confidence: 0.72,
  confidenceLabel: "보통",
  retakeRecommended: false,
  retakeReasons: [],
  signals: [{ label: "조명", ok: true, detail: "빛이 충분해요" }],
  source: "roi-calibrated",
  raw: {},
};
// Five weeks with one missing in the middle; the newest one is this week.
const WEEKS_AGO = [5, 4, 3, 1, 0];
const LOG = WEEKS_AGO.map((weeks, i) => ({ base: "jelly", shine: i % 3, thirst: 1, quick: 2, ts: Date.now() - weeks * 7 * DAY }));
const SHELF = [{ id: "own-1", name: "Green tea", ts: Date.now() - 3 * 7 * DAY }];
const DUE_USE = [{ id: "use-1", sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: Date.now() - 20 * DAY }];
const DRAFT = { bare: 1, noon: 1, react: 1, concerns: ["모공"], avoid: [] };

async function open(browser: Browser, lang: Lang, path: string, { session = {}, local = {} }: { session?: Store; local?: Store } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, reducedMotion: "reduce" });
  await context.addInitScript(
    ([l, s, d]) => {
      localStorage.setItem("aru.lang", l as string);
      const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
      for (const [key, value] of Object.entries(s as Store)) sessionStorage.setItem(key, text(value));
      for (const [key, value] of Object.entries(d as Store)) localStorage.setItem(key, text(value));
    },
    [lang, session, local] as const,
  );
  const page = await context.newPage();
  await page.goto(path);
  // `lang` too: an Arabic visitor gets the English page first, and LanguageProvider remounts
  // the tree when the dictionary lands.
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  await expect(page.locator("main h1").first()).toBeVisible();
  await fontsReady(page);
  return { context, page };
}

/**
 * Where everything on the page sits in Arabic, and where the same nodes sit once the page is
 * turned to left-to-right, with nothing else changed. Returns the ones that are not each
 * other's mirror image.
 *
 * Left out, each because it may differ without being wrong:
 *  - anything inside `dir="ltr"` (a page count, a guide) keeps its own direction;
 *  - drawings, and the share card, which is drawn for the image file;
 *  - the exact extent of a line that holds an inline child with its own margin or padding.
 *    The bidi algorithm decides which end that space lands on. The child's box still counts.
 */
function mirrorReport() {
  const root = document.documentElement;
  const main = document.querySelector("main");
  const own = main?.getAttribute("dir") ?? null;
  const nodes = [...document.body.querySelectorAll<HTMLElement>("*")].filter(
    (el) => !el.closest("script, style, [data-testid=share-card]") && !el.parentElement?.closest("svg, [dir=ltr]") && el.checkVisibility({ visibilityProperty: true }),
  );
  // Decided once, on the Arabic page: turning the page changes what "[dir]" says.
  const follows = new Set(nodes.filter((el) => { const from = el.closest("[dir]"); return from === root || from === main; }));
  const spaced = new Set(
    nodes.filter((el) =>
      [...el.children].some((child) => {
        const style = getComputedStyle(child);
        return style.display === "inline" && [style.marginLeft, style.marginRight, style.paddingLeft, style.paddingRight].some((value) => parseFloat(value) !== 0);
      }),
    ),
  );
  const name = (el: HTMLElement) => `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : ""} "${(el.textContent ?? "").trim().slice(0, 40)}"`;

  const measure = () => {
    for (const row of document.querySelectorAll(".chip-scroll, .tabs, main *")) if (row.scrollLeft !== 0) row.scrollLeft = 0;
    const width = root.clientWidth;
    const found: { what: string; start: number; end: number; width: number }[] = [];
    for (const el of nodes) {
      const { display } = getComputedStyle(el);
      if (display === "inline" || display === "contents") continue;
      const box = el.getBoundingClientRect();
      if (box.width > 0) found.push({ what: `box ${name(el)}`, start: box.left, end: box.right, width });
      if (!follows.has(el) || spaced.has(el)) continue;
      if (![...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      // Arabic lays one visual line out as several client rects (one per bidi run).
      const lines: { middle: number; left: number; right: number }[] = [];
      for (const rect of range.getClientRects()) {
        if (rect.width < 0.5) continue;
        const middle = (rect.top + rect.bottom) / 2;
        const line = lines.find((known) => Math.abs(known.middle - middle) < 8);
        if (line) {
          line.left = Math.min(line.left, rect.left);
          line.right = Math.max(line.right, rect.right);
        } else lines.push({ middle, left: rect.left, right: rect.right });
      }
      lines.forEach((line, i) => found.push({ what: `line ${i + 1} of ${name(el)}`, start: line.left, end: line.right, width }));
    }
    return found;
  };

  const rtl = measure();
  root.dir = "ltr";
  if (own) main?.setAttribute("dir", "ltr");
  const ltr = measure();
  root.dir = "rtl";
  if (own) main?.setAttribute("dir", own);

  const wrong: string[] = [];
  if (rtl.length !== ltr.length) wrong.push(`${rtl.length} pieces in Arabic, ${ltr.length} turned round`);
  rtl.forEach((piece, i) => {
    const other = ltr[i];
    if (other?.what !== piece.what) {
      if (rtl.length === ltr.length) wrong.push(`${piece.what} became ${other?.what}`);
      return;
    }
    const [start, end] = [piece.width - other.end, piece.width - other.start];
    if (Math.abs(piece.start - start) > 1 || Math.abs(piece.end - end) > 1) {
      wrong.push(`${piece.what}: ${Math.round(piece.start)}…${Math.round(piece.end)}, mirror image ${Math.round(start)}…${Math.round(end)}`);
    }
  });
  return { boxes: rtl.filter((piece) => piece.what.startsWith("box")).length, lines: rtl.filter((piece) => piece.what.startsWith("line")).length, wrong };
}

type Screen = { name: string; path: string; session?: Store; local?: Store; ready?: (page: Page) => Promise<void> };
const RESULT = { gyeol_survey: SURVEY, gyeol_reads: READS, aru_friend_type_v1: "dew" };

const SCREENS: Screen[] = [
  { name: "home", path: "/" },
  {
    name: "home with the language list open",
    path: "/",
    ready: async (page) => {
      await page.getByRole("button", { name: "Language", exact: true }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
    },
  },
  { name: "home for a returning visitor", path: "/", local: { aru_last_result: { survey: SURVEY, scan: null, reads: null, ts: Date.now() } }, ready: async (page) => expect(page.getByTestId("return-banner")).toBeVisible() },
  { name: "the quiz's first question", path: "/survey" },
  { name: "the quiz's chips", path: "/survey", session: { aru_survey_draft_v1: { ...DRAFT, step: 3 } }, ready: (page) => expectQuizStep(page, 4) },
  { name: "the camera screen before the camera", path: "/scan", ready: async (page) => expect(page.getByTestId("scan-start")).toBeVisible() },
  { name: "the result: my texture", path: "/report", session: RESULT, ready: async (page) => expect(page.getByTestId("type-axes")).toBeVisible() },
  { name: "the result: products", path: "/report", session: { ...RESULT, aru_report_step_v1: "1" }, ready: async (page) => expect(page.getByTestId("product-card").first()).toBeVisible() },
  { name: "the result: routine", path: "/report", session: { ...RESULT, aru_report_step_v1: "2" }, ready: async (page) => expect(page.locator("main ol h3").first()).toBeVisible() },
  { name: "the shops", path: "/care", session: RESULT, ready: async (page) => expect(page.getByTestId("care-product").first()).toBeVisible() },
  { name: "the log with weeks and products", path: "/log", local: { aru_skin_log_v1: LOG, aru_shelf_v1: SHELF }, ready: async (page) => expect(page.getByTestId("week-chart")).toBeVisible() },
  { name: "the log, empty", path: "/log" },
  { name: "a check-in that is due", path: "/checkin", local: { gyeol_purchases: DUE_USE }, ready: async (page) => expect(page.getByRole("article").first()).toBeVisible() },
  { name: "the image screen", path: "/studio", session: RESULT, ready: async (page) => expect(page.getByTestId("share-card")).toBeVisible() },
  { name: "the image screen without a result", path: "/studio" },
  { name: "privacy", path: "/privacy" },
  { name: "unsubscribe", path: "/unsubscribe?token=not-a-real-token" },
  { name: "a shared type page", path: "/t/ar/jelly?via=friend" },
  { name: "an address that is not there", path: "/nowhere" },
];

for (const { name, path, session, local, ready } of SCREENS) {
  test(`every box and line in Arabic is the mirror image of its left-to-right place: ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "ar", path, { session, local });
    await ready?.(page);
    // What a visitor can unfold belongs to the screen too.
    await page.evaluate(() => document.querySelectorAll("main details").forEach((el) => ((el as HTMLDetailsElement).open = true)));
    const { boxes, lines, wrong } = await page.evaluate(mirrorReport);

    // The smallest screen, the one for a missing address, has 11 boxes and 5 lines.
    expect(boxes, "hardly anything was measured").toBeGreaterThanOrEqual(10);
    expect(lines, "hardly any text was measured").toBeGreaterThanOrEqual(5);
    expect(wrong, "these stayed on their physical side").toEqual([]);
    await context.close();
  });
}

for (const lang of ["ar", "en"] as const) {
  const rtl = lang === "ar";
  const where = rtl ? "under Arabic" : "in LTR";

  test(`/privacy's button rows and summary links begin at the reading start ${where}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/privacy");
    const insets = await page.evaluate((ar) => {
      const width = document.documentElement.clientWidth;
      const from = (el: Element) => { const box = el.getBoundingClientRect(); return Math.round(ar ? width - box.right : box.left); };
      const rows = [...new Set([...document.querySelectorAll("main button")].map((button) => button.parentElement as HTMLElement))];
      return { rows: rows.map((row) => from(row.firstElementChild as Element)), links: [...document.querySelectorAll('main h2 a[href^="#"]')].map(from) };
    }, rtl);
    expect(insets.rows.length, "the privacy screen should still offer its export/delete buttons").toBeGreaterThanOrEqual(4);
    expect(insets.links).toHaveLength(3);
    for (const inset of [...insets.rows, ...insets.links]) expect(inset, "a control left the reading start of the page").toBe(20);
    await context.close();
  });

  test(`the pre-camera intro puts each icon before its line and starts the line beside it ${where}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/scan");
    await expect(page.getByTestId("scan-start")).toBeVisible();
    // The last list. The one before it names the dabs on the drawn face, inside the card.
    const rows = await page.locator("main ul").last().locator("> li").evaluateAll((items, ar) =>
      items.map((row) => {
        const width = document.documentElement.clientWidth;
        const [icon, text] = [...row.children] as HTMLElement[];
        const range = document.createRange();
        range.selectNodeContents(text);
        const tops = new Map<number, { left: number; right: number }>();
        for (const rect of range.getClientRects()) {
          if (rect.width <= 0) continue;
          const line = tops.get(Math.round(rect.top)) ?? { left: rect.left, right: rect.right };
          tops.set(Math.round(rect.top), { left: Math.min(line.left, rect.left), right: Math.max(line.right, rect.right) });
        }
        const [i, t] = [icon.getBoundingClientRect(), text.getBoundingClientRect()];
        return {
          align: getComputedStyle(text).textAlign,
          iconIn: Math.round(ar ? width - i.right : i.left),
          gap: Math.round(ar ? i.left - t.right : t.left - i.right),
          linesIn: [...tops.values()].map((line) => Math.round(ar ? t.right - line.right : line.left - t.left)),
        };
      }), rtl);

    expect(rows, "the intro should still list its two points").toHaveLength(2);
    for (const row of rows) {
      expect(row.align, "the scan intro list aligned to the physical left").toBe("start");
      expect(row.iconIn, "an icon left the reading start of its line").toBe(20);
      expect(row.gap, "the space between the icon and its line moved to the wrong side").toBe(14);
      for (const inset of row.linesIn) expect(inset, "an intro line started at the far end of its column").toBeLessThanOrEqual(1);
    }
    await context.close();
  });

  test(`the quiz's progress fills from the reading start ${where}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/survey", { session: { aru_survey_draft_v1: { ...DRAFT, step: 1 } } });
    await expectQuizStep(page, 2);
    const bar = page.getByRole("progressbar");
    // Two of five. The colours cross-fade, so wait for the second piece to arrive.
    const ink = await page.locator("main h1").evaluate((el) => getComputedStyle(el).color);
    await expect(bar.locator(":scope > span").nth(1)).toHaveCSS("background-color", ink);
    const { pieces, barIn, countAfter } = await bar.evaluate((el, ar) => {
      const width = document.documentElement.clientWidth;
      const from = (node: Element) => { const box = node.getBoundingClientRect(); return ar ? width - box.right : box.left; };
      return {
        barIn: Math.round(from(el)),
        countAfter: from(el.nextElementSibling as Element) > from(el),
        pieces: [...el.children].map((piece) => ({ from: from(piece), colour: getComputedStyle(piece).backgroundColor })).sort((a, b) => a.from - b.from),
      };
    }, rtl);
    expect(pieces).toHaveLength(5);
    expect(pieces.map((piece) => piece.colour === ink), "the answered part is not at the reading start").toEqual([true, true, false, false, false]);
    expect(barIn).toBe(20);
    expect(Math.round(pieces[0].from)).toBe(20);
    expect(countAfter, "the count belongs after the bar").toBe(true);
    await context.close();
  });

  test(`the week chart runs from the oldest week at the reading start to this week ${where}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/log", { local: { aru_skin_log_v1: LOG, aru_shelf_v1: SHELF } });
    const chart = page.getByTestId("week-chart");
    await expect(chart).toBeVisible();
    const weeks = await chart.getByRole("group").getByRole("button").evaluateAll((buttons, ar) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const width = document.documentElement.clientWidth;
        const middle = (box.left + box.right) / 2;
        return { name: button.getAttribute("aria-label") ?? "", pressed: button.getAttribute("aria-pressed") === "true", middle, width: box.width, from: ar ? width - middle : middle };
      }), rtl);
    const span = Math.max(...WEEKS_AGO) + 1;
    expect(weeks).toHaveLength(span);
    expect(weeks.map((week) => week.from), "a later week sits before an earlier one").toEqual([...weeks].map((week) => week.from).sort((a, b) => a - b));
    expect(weeks.map((week) => week.pressed), "the chart opens on this week, at the reading end").toEqual(weeks.map((_, i) => i === span - 1));

    // The two dates under the chart name the week above them.
    const dates = await chart.locator(".tnum > span").evaluateAll((spans) => spans.map((el) => { const box = el.getBoundingClientRect(); return { text: el.textContent ?? "", middle: (box.left + box.right) / 2 }; }));
    expect(dates).toHaveLength(2);
    expect(weeks[0].name).toContain(dates[0].text);
    expect(weeks[span - 1].name).toContain(dates[1].text);
    expect(Math.abs(dates[0].middle - weeks[0].middle), "the oldest date is not under the oldest week").toBeLessThan(weeks[0].width);
    expect(Math.abs(dates[1].middle - weeks[span - 1].middle), "the newest date is not under the newest week").toBeLessThan(weeks[0].width);

    // Every mark is centred in its own week's column: three dots a logged week, none in the
    // skipped one, and the triangle in the week the product was started.
    const marks = await chart.evaluate((figure) => {
      const painted = [...figure.querySelectorAll<HTMLElement>("[aria-hidden] span")].map((el) => ({ box: el.getBoundingClientRect(), style: getComputedStyle(el) }));
      const middle = ({ box }: { box: DOMRect }) => (box.left + box.right) / 2;
      return {
        dots: painted.filter(({ box, style }) => box.width === 10 && box.height === 10 && style.borderTopLeftRadius === "5px").map(middle),
        triangles: painted.filter(({ box, style }) => box.width === 12 && parseFloat(style.borderBottomWidth) === 9).map(middle),
      };
    });
    const logged = WEEKS_AGO.map((ago) => weeks[span - 1 - ago].middle);
    expect(marks.dots).toHaveLength(3 * logged.length);
    marks.dots.forEach((dot, i) => expect(Math.abs(dot - logged[i % logged.length]), "a dot is not under its week").toBeLessThanOrEqual(1));
    expect(marks.triangles).toHaveLength(1);
    expect(Math.abs(marks.triangles[0] - weeks[span - 1 - 3].middle), "the start mark is not under its week").toBeLessThanOrEqual(1);
    await context.close();
  });
}
