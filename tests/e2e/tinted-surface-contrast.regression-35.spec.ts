import { expect, test, type Browser, type Page } from "@playwright/test";
import { TEXTURE_KEYS, type TextureKey } from "@/lib/texture-type";
import { expectQuizStep, openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * Cycle 49's accessibility pass computed every colour token against `#ffffff`. Two of
 * them clear WCAG 2.2 AA there and fail on `--surface-tint` #f5f5f5, and `/privacy` is
 * where they render on it — its two `noticeStyle` cards. Measured at 360x800 on a
 * production build, `ko` and `en`, before the fix:
 *
 *   `--bronze`  #767676  4.542:1 on white, 4.166:1 on the tint  (the card's eyebrow)
 *   `--plum`    #d9362b  4.653:1 on white, 4.268:1 on the tint  (`dangerBtn`)
 *
 * Both are body-size text, so the floor is 4.5 (SC 1.4.3). `--bronze` is now #6e6e6e and
 * `dangerBtn` now takes `--plum-press` #c22e23; `--plum` itself is untouched, because it
 * is the primary CTA colour on every screen and it already moved last cycle.
 *
 * This spec measures the ratio against the colours the BROWSER resolves on the element
 * that actually renders, not against hex literals, and it reads the background off the
 * ancestor chain — so it fails if the token moves back, if the card stops being tinted in
 * a way that changes the maths, or if the style stops applying. It also asserts the card
 * really is tinted and not white, because a white card would make the whole measurement
 * vacuous: that is the mistake this spec exists to stop being repeated.
 *
 * The 7 other `--surface-tint` backgrounds listed next were checked by the same sweep
 * (`app/components/product-card.tsx:109,115`, `app/report/page.tsx:633,642`,
 * `app/checkin/page.tsx:240`, `app/studio/page.tsx:173,180`) and pass: they carry
 * `--ink`, `--ink-soft`, `--success` or `--text-muted` #6e6e6e (4.677:1 on the tint). The
 * two disabled submit buttons that put `--muted` on the tint
 * (`app/survey/page.tsx:245`, `app/checkin/page.tsx:225`) are an inactive user interface
 * component, which SC 1.4.3's Incidental exception excludes.
 *
 * (Supervisor, cycle 50 review: the count above said 6 and listed 7. The list is not every
 * `--surface-tint` use either — `app/survey/page.tsx:140`, `app/report/page.tsx:46` and
 * `app/scan/scan-styles.ts:34` carry no text, and `scan-styles.ts:85`'s `stepBtn` is
 * `--ink`. And `--surface-tint` is not the only tint: `--plum-soft` is the retake card's
 * background, which the last test in this file covers.)
 *
 * Cycle 51: two error messages were written `color: var(--danger)`, a token defined
 * NOWHERE. An unresolvable `var()` with no fallback makes the declaration invalid at
 * computed-value time, and `color` is inherited, so the line rendered in the colour it
 * inherited instead of a red. No happy path shows that line, which is why three contrast
 * sweeps walked past it. The save-failure test below renders it.
 *
 * 2026-12 redesign: the tinted cards, `--bronze`, `dangerBtn` and the pink ingredient tag
 * are gone from every visitor screen (the tokens survive for the research screens, and
 * tests/contrast-matrix.test.ts holds token against token). Text now sits on white, or on
 * one of eight texture colours with a picture of the texture on the same block. A picture
 * is not a background-color, so reading the ancestor chain, which is what this file used to
 * do, would measure the landing page's line against the flat colour and never see the
 * shadow it is printed on. So it measures pixels: the screen is photographed with its text
 * and once more with the text made transparent, the pixels that changed are the letters,
 * and each one is compared with what is behind it in the second photograph. The lowest
 * pixel counts. The control test does the same for what marks a control or its state
 * (SC 1.4.11, 3:1).
 */

type Lang = "ko" | "en" | "ja" | "zh" | "ar";
type Store = Record<string, unknown>;
type Rgb = [number, number, number];

const DAY = 864e5;
const PHONE = { width: 360, height: 800 };
/** The three feel answers that lead to each texture (lib/texture-type.ts). A wrong row fails
 *  the check that the block has its texture's colour. */
const FEEL: Record<TextureKey, { bare: number; noon: number; react: number }> = {
  watergel: { bare: 1, noon: 3, react: 0 },
  jelly: { bare: 1, noon: 3, react: 1 },
  dew: { bare: 3, noon: 2, react: 0 },
  foam: { bare: 3, noon: 2, react: 2 },
  cream: { bare: 0, noon: 0, react: 0 },
  balm: { bare: 0, noon: 0, react: 2 },
  milk: { bare: 2, noon: 0, react: 0 },
  cotton: { bare: 2, noon: 0, react: 2 },
};
const surveyFor = (key: TextureKey) => ({ type: "복합성", concerns: ["모공"], category: "토너", budget: 999999, avoid: ["향료"], feel: FEEL[key] });
const RETAKE_READS = {
  oil: { value: "유분 많음", level: 2, calm: false },
  pores: { value: "결 약간 보임", level: 1, calm: false },
  redness: { value: "붉은기 약간", level: 1, calm: false },
  overall: { value: "균형 관리 필요", level: 2, calm: false },
  headline: "T존 유분과 피부결을 함께 볼게요",
  narrative: "T존 유분감이 비교적 뚜렷해요.",
  confidence: 0.41,
  confidenceLabel: "낮음",
  retakeRecommended: true,
  retakeReasons: ["촬영 프레임 사이에 신호가 조금 흔들렸어요"],
  signals: [{ label: "조명", ok: false, detail: "빛이 충분해요" }],
  source: "roi-calibrated",
  raw: {},
};
const week = (base: TextureKey, ago: number) => ({ base, shine: 1, thirst: 1, quick: 1, ts: Date.now() - ago * 7 * DAY });
const SHELF = [{ id: "own-1", name: "Green tea", ts: Date.now() - 21 * DAY }];
const DUE_USE = [{ id: "use-1", sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: Date.now() - 20 * DAY }];

async function open(browser: Browser, lang: Lang, path: string, { session = {}, local = {}, viewport = PHONE }: { session?: Store; local?: Store; viewport?: { width: number; height: number } } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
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
  await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
  await expect(page.locator("main h1").first()).toBeVisible();
  return { context, page };
}

/** Everything unfolded, every picture loaded and nothing moving, so a photograph is final. */
async function settle(page: Page) {
  await fontsReady(page);
  await page.evaluate(async () => {
    document.querySelectorAll("main details").forEach((el) => ((el as HTMLDetailsElement).open = true));
    await Promise.all(
      [...document.images].map(async (image) => {
        image.loading = "eager";
        await image.decode().catch(() => {});
      }),
    );
    document.getAnimations().forEach((animation) => animation.finish());
  });
}

/** What a design token resolves to on this page. */
async function token(page: Page, name: string): Promise<Rgb> {
  const color = await page.evaluate((variable) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${variable})`;
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);
  return color.match(/\d+/g)!.slice(0, 3).map(Number) as Rgb;
}

// WCAG relative luminance and contrast ratio, from the normative definitions. Same
// formula as tests/e2e/conversion-path-accessibility.spec.ts. Handed to the browser as text.
const WCAG = `
  const channel = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = (c) => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const pixels = async (png) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
`;

type Line = { text: string; color: Rgb; px: number; large: boolean; ratio: number; behind: Rgb; pixels: number };

/** Every line of text under `scope`, with the contrast of its worst pixel. */
async function paintedText(page: Page, scope = "body", { tabbar = false }: { tabbar?: boolean } = {}): Promise<Line[]> {
  await settle(page);
  // The bar is fixed, so in a full-page photograph it covers a strip of the content. It is
  // measured by itself.
  const bar = tabbar ? null : await page.addStyleTag({ content: ".tabbar { visibility: hidden !important }" });
  const shot = async () => (await page.screenshot({ fullPage: !tabbar, animations: "disabled", caret: "hide" })).toString("base64");
  const withText = await shot();
  const lines = await page.evaluate(([selector, inView]) => {
    // Where the photograph starts: the top of the page, or for the bar the top of the screen.
    const down = inView ? 0 : scrollY;
    const found: { text: string; color: string; opacity: number; px: number; weight: number; left: number; top: number; right: number; bottom: number }[] = [];
    const walker = document.createTreeWalker(document.querySelector(selector as string) as Element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement as HTMLElement;
      if (!node.textContent?.trim() || el.closest("script, style, .sr-only") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const style = getComputedStyle(el);
      let opacity = 1;
      const windows: DOMRect[] = [];
      for (let up: Element | null = el; up; up = up.parentElement) {
        const { opacity: own, overflowX } = getComputedStyle(up);
        opacity *= Number(own);
        if (overflowX !== "visible" && up !== document.documentElement && up !== document.body) windows.push(up.getBoundingClientRect());
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width <= 1) continue;
        // Scrolled out of its row (chips, the comparison table): not on the screen.
        const middle = (rect.left + rect.right) / 2;
        if (middle < 0 || middle > document.documentElement.clientWidth || windows.some((box) => middle < box.left || middle > box.right)) continue;
        found.push({ text: node.textContent.trim().slice(0, 40), color: style.color, opacity, px: parseFloat(style.fontSize), weight: Number(style.fontWeight), left: rect.left, top: rect.top + down, right: rect.right, bottom: rect.bottom + down });
      }
    }
    return found;
  }, [scope, tabbar] as const);
  const hidden = await page.addStyleTag({ content: "*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-decoration-color: transparent !important; transition: none !important }" });
  const withoutText = await shot();
  await hidden.evaluate((el) => (el as Element).remove());
  await bar?.evaluate((el) => (el as Element).remove());

  return page.evaluate(
    async ([wcag, a, b, measured]) => {
      const { pixels, contrast } = (await eval(`(async () => { ${wcag}; return { pixels, contrast }; })()`)) as { pixels: (png: string) => Promise<ImageData>; contrast: (a: number[], b: number[]) => number };
      const [painted, bare] = [await pixels(a as string), await pixels(b as string)];
      return (measured as typeof lines).map((line) => {
        const [red, green, blue, alpha = 1] = line.color.match(/[\d.]+/g)!.map(Number);
        let worst = { ratio: 99, behind: [255, 255, 255] };
        let count = 0;
        for (let y = Math.max(0, Math.floor(line.top)); y < Math.min(bare.height, Math.ceil(line.bottom)); y += 1) {
          for (let x = Math.max(0, Math.floor(line.left)); x < Math.min(bare.width, Math.ceil(line.right)); x += 1) {
            const i = (y * bare.width + x) * 4;
            const behind = [bare.data[i], bare.data[i + 1], bare.data[i + 2]];
            const change = behind.reduce((sum, value, c) => sum + Math.abs(value - painted.data[i + c]), 0);
            if (change < 24) continue;
            count += 1;
            const shown = [red, green, blue].map((value, c) => value * alpha * line.opacity + behind[c] * (1 - alpha * line.opacity));
            const ratio = contrast(shown, behind);
            if (ratio < worst.ratio) worst = { ratio, behind };
          }
        }
        return { text: line.text, color: [red, green, blue] as [number, number, number], px: line.px, large: line.px >= 24 || (line.px >= 18.66 && line.weight >= 700), ratio: worst.ratio, behind: worst.behind as [number, number, number], pixels: count };
      });
    },
    [WCAG, withText, withoutText, lines] as const,
  );
}

/** The lines under the floor (SC 1.4.3), in words, and a check that the rest were really seen. */
function tooFaint(lines: Line[], where = ""): string[] {
  expect(lines.filter((line) => line.pixels === 0).map((line) => line.text), `${where} text that left no mark on the photograph was not measured`).toEqual([]);
  return lines
    .filter((line) => line.ratio < (line.large ? 3 : 4.5))
    .map((line) => `${where}"${line.text}" rgb(${line.color}) on rgb(${line.behind}) = ${line.ratio.toFixed(2)}:1 at ${line.px}px`);
}

const near = (a: Rgb, b: Rgb) => a.every((value, i) => Math.abs(value - b[i]) <= 6);

/**
 * The landing page's block changes colour with the swatch that is pressed. On a phone the
 * picture lies behind the name and the line, and the shorter the phone, the further up it
 * they climb, so a common short one is measured as well.
 */
for (const viewport of [PHONE, { width: 360, height: 640 }]) {
  for (const lang of ["ko", "en", "ja", "zh", "ar"] as const) {
    test(`the landing block's text clears WCAG AA on all eight textures in ${lang} at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
      test.setTimeout(90_000);
      const { context, page } = await open(browser, lang, "/", { viewport });
      const block = page.locator("main .under-header");
      const swatches = block.locator(".swatches button");
      await expect(swatches).toHaveCount(TEXTURE_KEYS.length);
      const faint: string[] = [];
      for (const [i, key] of TEXTURE_KEYS.entries()) {
        await swatches.nth(i).click();
        await expect(swatches.nth(i)).toHaveAttribute("aria-pressed", "true");
        const colour = await token(page, `--tex-${key}`);
        await expect(block).toHaveCSS("background-color", `rgb(${colour.join(", ")})`);
        const lines = await paintedText(page, "main .under-header");
        // The question, the promise, the name, its line, the button and the camera link.
        expect(lines.length, `${key}: hardly any text was measured`).toBeGreaterThanOrEqual(6);
        faint.push(...tooFaint(lines, `${key}: `));
      }
      expect(faint).toEqual([]);
      await context.close();
    });
  }
}

for (const key of TEXTURE_KEYS) {
  test(`all text on the screens in the ${key} colour clears WCAG AA`, async ({ browser }) => {
    test.setTimeout(90_000);
    const survey = surveyFor(key);
    const last = { survey, scan: null, reads: null, ts: Date.now() };
    const screens = [
      { name: "/report", path: "/report", session: { gyeol_survey: survey, gyeol_reads: RETAKE_READS, aru_friend_type_v1: "dew" } },
      { name: "/ for a returning visitor", path: "/", local: { aru_last_result: last } },
      { name: "/log with this week saved", path: "/log", local: { aru_last_result: last, aru_skin_log_v1: [3, 2, 1, 0].map((ago) => week(key, ago)), aru_shelf_v1: SHELF } },
      { name: "/t", path: `/t/en/${key}?via=friend` },
    ];
    for (const { name, path, session, local } of screens) {
      const { context, page } = await open(browser, "en", path, { session, local });
      const colour = await token(page, `--tex-${key}`);
      const block = page.locator("main .under-header").first();
      await expect(block, `${name} should open on the ${key} colour`).toHaveCSS("background-color", `rgb(${colour.join(", ")})`);
      const lines = await paintedText(page);
      expect(lines.filter((line) => near(line.behind, colour)).length, `${name}: hardly any text was measured on the colour`).toBeGreaterThanOrEqual(3);
      expect(tooFaint(lines, `${name}: `)).toEqual([]);
      await context.close();
    }
  });

  test(`the picture to share clears WCAG AA in the ${key} colour`, async ({ browser }) => {
    test.setTimeout(90_000);
    const faint: string[] = [];
    // Wide enough that the preview is not scaled down: the saved file has no smaller text.
    // Every language: the words start and end elsewhere, so each lies on other pixels.
    for (const [lang, format] of (["ko", "en", "ja", "zh", "ar"] as const).flatMap((l) => (["story", "post"] as const).map((f) => [l, f] as const))) {
      const { context, page } = await open(browser, lang, "/studio", { viewport: { width: 1200, height: 1400 }, session: { gyeol_survey: surveyFor(key), aru_studio_draft_v1: { format } } });
      const colour = await token(page, `--tex-${key}`);
      await expect(page.getByTestId("share-card")).toBeVisible();
      const lines = await paintedText(page, "[data-testid=share-card]");
      expect(lines.length, `${format}: hardly any text was measured`).toBeGreaterThanOrEqual(10);
      expect(lines.some((line) => near(line.behind, colour)), `${format}: the card is not in the ${key} colour`).toBe(true);
      faint.push(...tooFaint(lines, `${lang} ${format}: `));
      await context.close();
    }
    expect(faint).toEqual([]);
  });
}

type Screen = {
  name: string;
  path: string;
  session?: Store;
  local?: Store;
  act?: (page: Page) => Promise<unknown>;
  /** Colours that have to be among the measured text, so a screen that lost its muted line,
   *  its pressed chip or its warning cannot pass by having nothing to check. */
  holds: string[];
  lines: number;
  /** The sentence about commission next to a shop link: the smallest muted text there is. */
  disclosure?: number;
};
const RESULT = { gyeol_survey: surveyFor("jelly") };
const MUTED = "--text-muted";
const ON_INK = "--paper";

const SCREENS: Screen[] = [
  { name: "/report's reading that asks for a retake", path: "/report", session: { ...RESULT, gyeol_reads: RETAKE_READS }, holds: [MUTED, "--alert"], lines: 30 },
  { name: "/report's products", path: "/report", session: RESULT, act: (page) => openReportTab(page, 1), holds: [MUTED, "--ink-soft", ON_INK], lines: 80, disclosure: 3 },
  { name: "/report's routine", path: "/report", session: RESULT, act: (page) => openReportTab(page, 2), holds: [MUTED, "--ink-soft", ON_INK], lines: 30 },
  {
    name: "/care with the other shops open",
    path: "/care",
    session: RESULT,
    act: async (page) => {
      for (const toggle of await page.getByTestId("care-product").locator("button[aria-expanded]").all()) await toggle.click();
    },
    holds: [MUTED, "--ink-soft", ON_INK],
    lines: 40,
    disclosure: 3,
  },
  { name: "/survey with an answer pressed", path: "/survey", session: { aru_survey_draft_v1: { bare: 1, noon: 1, react: 1, concerns: [], avoid: [], step: 0 } }, act: (page) => expect(page.locator('main [aria-pressed="true"]')).toHaveCount(1), holds: [ON_INK, MUTED], lines: 6 },
  { name: "/survey's chips, some pressed", path: "/survey", session: { aru_survey_draft_v1: { bare: 1, noon: 1, react: 1, concerns: ["모공"], avoid: [], step: 3 } }, act: (page) => expectQuizStep(page, 4), holds: [ON_INK, MUTED], lines: 10 },
  { name: "/scan before the camera", path: "/scan", holds: [MUTED, ON_INK], lines: 8 },
  { name: "/log with a question open and weeks behind it", path: "/log", local: { aru_last_result: { survey: surveyFor("jelly"), scan: null, reads: null, ts: Date.now() }, aru_skin_log_v1: [3, 2, 1].map((ago) => week("jelly", ago)), aru_shelf_v1: SHELF }, act: (page) => page.locator("main .chip").first().click(), holds: [MUTED, "--ink-soft", ON_INK], lines: 30 },
  { name: "/checkin with a product due", path: "/checkin", local: { gyeol_purchases: DUE_USE }, act: (page) => page.getByRole("article").getByRole("group").first().getByRole("button").first().click(), holds: [MUTED], lines: 10 },
  { name: "/studio without a result", path: "/studio", holds: [ON_INK, "--ink-soft"], lines: 4 },
  // Nothing is stored, so its clearing buttons are in the disabled colour.
  { name: "/privacy", path: "/privacy", holds: ["--ink", "--ink-soft", "--muted"], lines: 60 },
  { name: "/unsubscribe", path: "/unsubscribe?token=not-a-real-token", holds: [MUTED], lines: 6 },
  { name: "an address that is not there", path: "/nowhere", holds: [ON_INK], lines: 4 },
];

for (const { name, path, session, local, act, holds, lines: least, disclosure } of SCREENS) {
  for (const lang of ["ko", "en"] as const) {
    test(`every line of text on ${name} clears WCAG AA in ${lang}`, async ({ browser }) => {
      test.setTimeout(60_000);
      const { context, page } = await open(browser, lang, path, { session, local });
      await act?.(page);
      const lines = await paintedText(page);
      expect(lines.length, "hardly any text was measured").toBeGreaterThanOrEqual(least);
      for (const variable of holds) {
        const colour = await token(page, variable);
        expect(lines.some((line) => String(line.color) === String(colour)), `no text in ${variable} was measured`).toBe(true);
      }
      if (disclosure) {
        const colour = await token(page, MUTED);
        expect(lines.filter((line) => line.px === 12 && String(line.color) === String(colour)).length, "the commission sentences were not measured").toBeGreaterThanOrEqual(disclosure);
      }
      expect(tooFaint(lines)).toEqual([]);

      if (await page.locator(".tabbar").count()) {
        const bar = await paintedText(page, ".tabbar", { tabbar: true });
        expect(bar.length, "the bar's labels were not measured").toBeGreaterThanOrEqual(5);
        expect(tooFaint(bar, "tab bar: ")).toEqual([]);
      }
      await context.close();
    });
  }
}

test("a field's hint clears WCAG AA on the field", async ({ browser }) => {
  // A placeholder is not a text node, so the photographs above miss it. Both colours are flat.
  const { context, page } = await open(browser, "en", "/log");
  const field = page.locator("input.field[placeholder]").first();
  await expect(field).toBeVisible();
  const ratio = await field.evaluate((el, wcag) => {
    const contrast = eval(`(() => { ${wcag}; return contrast; })()`) as (a: number[], b: number[]) => number;
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const [hint, fill] = [rgb(getComputedStyle(el, "::placeholder").color), rgb(getComputedStyle(el).backgroundColor)];
    if (hint.length !== 3 || fill.length !== 3) throw new Error("a see-through colour needs the photographs");
    return contrast(hint, fill);
  }, WCAG);
  expect(ratio).toBeGreaterThanOrEqual(4.5);
  await context.close();
});

/** Contrast between two points of the screen as it is now, each `[x, y]` in the viewport. */
async function between(page: Page, pairs: [name: string, a: [number, number], b: [number, number]][]) {
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
  const shot = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(
    async ([wcag, png, points]) => {
      const { pixels, contrast } = (await eval(`(async () => { ${wcag}; return { pixels, contrast }; })()`)) as { pixels: (png: string) => Promise<ImageData>; contrast: (a: number[], b: number[]) => number };
      const { data, width } = await pixels(png as string);
      const at = ([x, y]: [number, number]) => { const i = (Math.floor(y) * width + Math.floor(x)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
      return (points as [string, [number, number], [number, number]][]).map(([name, a, b]) => ({ name, ratio: Number(contrast(at(a), at(b)).toFixed(2)) }));
    },
    [WCAG, shot, pairs] as const,
  );
}
type Seen = { name: string; ratio: number };
const lost = (seen: Seen[]) => seen.filter(({ ratio }) => ratio < 3).map(({ name, ratio }) => `${name} ${ratio}:1`);

for (const key of TEXTURE_KEYS) {
  test(`what marks a control and its state clears 3:1 on the ${key} colour`, async ({ browser }) => {
    const seen: Seen[] = [];
    {
      const { context, page } = await open(browser, "en", "/report", { session: { gyeol_survey: surveyFor(key) } });
      const colour = await token(page, `--tex-${key}`);
      await expect(page.locator("main .under-header")).toHaveCSS("background-color", `rgb(${colour.join(", ")})`);
      // The open step: a line under its tab.
      const tab = (await page.getByRole("tab", { selected: true }).boundingBox())!;
      const middle = tab.x + tab.width / 2;
      seen.push(...(await between(page, [["the open step's line", [middle, tab.y + tab.height - 1.5], [middle, tab.y + tab.height + 4]]])));
      // Keyboard focus, on the block's own button.
      const button = page.locator("main .under-header .btn").first();
      await button.scrollIntoViewIfNeeded();
      await page.keyboard.press("Shift");
      await button.focus();
      await expect(button).toHaveCSS("outline-style", "solid");
      const box = (await button.boundingBox())!;
      const outline = await button.evaluate((el) => { const style = getComputedStyle(el); return parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth) / 2; });
      const x = box.x + box.width / 2;
      seen.push(...(await between(page, [
        ["the focus ring", [x, box.y - outline], [x, box.y - outline - 5]],
        ["the main button", [box.x + 12, box.y + 6], [x, box.y - outline - 5]],
      ])));
      await context.close();
    }
    {
      const { context, page } = await open(browser, "en", "/");
      const swatch = page.locator(".swatches button").nth(TEXTURE_KEYS.indexOf(key));
      await swatch.click();
      const colour = await token(page, `--tex-${key}`);
      await expect(page.locator("main .under-header")).toHaveCSS("background-color", `rgb(${colour.join(", ")})`);
      await page.mouse.move(1, 1);
      const box = (await swatch.boundingBox())!;
      const x = box.x + box.width / 2;
      seen.push(...(await between(page, [["the pressed swatch's ring", [x, box.y - 1.25], [x, box.y - 5]]])));
      await context.close();
    }
    expect(seen).toHaveLength(4);
    expect(lost(seen)).toEqual([]);
  });
}

test("a pressed answer, a pressed chip and an outlined button clear 3:1 on white", async ({ browser }) => {
  const seen: Seen[] = [];
  const edge = async (page: Page, name: string, selector: string) => {
    const control = page.locator(selector).first();
    await control.scrollIntoViewIfNeeded();
    const box = (await control.boundingBox())!;
    const x = box.x + box.width / 2;
    seen.push(...(await between(page, [[name, [x, box.y + 0.75], [x, box.y - 3]]])));
  };
  const quiz = await open(browser, "en", "/survey", { session: { aru_survey_draft_v1: { bare: 1, noon: 1, react: 1, concerns: [], avoid: [], step: 0 } } });
  await edge(quiz.page, "a pressed answer", '.choice[aria-pressed="true"]');
  await quiz.context.close();
  const products = await open(browser, "en", "/report", { session: RESULT });
  await openReportTab(products.page, 1);
  await edge(products.page, "a pressed chip", '.chip[aria-pressed="true"]');
  await products.context.close();
  const home = await open(browser, "en", "/");
  await edge(home.page, "an outlined button", ".btn-line");
  await home.context.close();
  expect(seen).toHaveLength(3);
  expect(lost(seen)).toEqual([]);
});

/**
 * Seven of the eight swatches on the landing page are not pressed. A swatch has no word on
 * it, so SC 1.4.11 asks for 3:1 between the block and whatever shows that it is there: the
 * ring round it, or the picture in it. An answer row, a chip and a field keep a paler border
 * than that, and may: the words in them are what identifies them.
 */
test("every swatch can be told from the block it lies on", async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page } = await open(browser, "en", "/");
  const swatches = page.locator(".swatches button");
  await expect(swatches).toHaveCount(TEXTURE_KEYS.length);
  const faint: string[] = [];
  for (const [shown, block] of TEXTURE_KEYS.entries()) {
    await swatches.nth(shown).click();
    await page.mouse.move(1, 1);
    await expect(page.locator("main .under-header")).toHaveCSS("background-color", `rgb(${(await token(page, `--tex-${block}`)).join(", ")})`);
    const pairs: Parameters<typeof between>[1] = [];
    for (const [i, key] of TEXTURE_KEYS.entries()) {
      const box = (await swatches.nth(i).boundingBox())!;
      const x = box.x + box.width / 2;
      const outside: [number, number] = [x, box.y - 5];
      pairs.push([`${key} ring`, [x, box.y - 0.75], outside]);
      const steps = [0.1, 0.3, 0.5, 0.7, 0.9];
      for (const down of steps) for (const across of steps) pairs.push([`${key} picture`, [box.x + box.width * across, box.y + box.height * down], outside]);
    }
    const seen = await between(page, pairs);
    for (const key of TEXTURE_KEYS) {
      const ratios = (part: string) => seen.filter(({ name }) => name === `${key} ${part}`).map(({ ratio }) => ratio).sort((a, b) => b - a);
      // The third of twenty-five points: a shape in the picture, not one glint on it.
      const best = Math.max(ratios("ring")[0], ratios("picture")[2]);
      if (best < 3) faint.push(`${key} on ${block} ${best}:1`);
    }
  }
  expect(faint).toEqual([]);
  await context.close();
});

/**
 * The state the --danger defect hid in: `Storage.prototype.setItem` throws for the
 * product-use key, exactly what a full or blocked localStorage does. Asserts both things
 * about the line: that it clears the AA floor on its background, and that its colour is the
 * one the stylesheet names, so an inherited fallback that happens to pass contrast cannot
 * satisfy it.
 */
for (const lang of ["ko", "en"] as const) {
  test(`the product card's save-failure line is a named colour and clears AA in ${lang}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/report", { session: RESULT });
    // Refuse exactly the write the "start using" button makes. Everything else on the page
    // keeps its storage, so nothing else changes state.
    await page.evaluate(() => {
      const native = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === "gyeol_purchases") throw new DOMException("QuotaExceededError", "QuotaExceededError");
        return native.call(this, key, value);
      };
    });
    await openReportTab(page, 1);
    const card = page.getByTestId("product-card").first();
    await card.getByRole("button").last().click();
    const error = card.locator('p[role="status"]:not(.sr-only)');
    await expect(error).toBeVisible();
    await expect(error).not.toBeEmpty();

    const lines = await paintedText(page, '[data-testid="product-card"] p[role="status"]:not(.sr-only)');
    expect(lines.length).toBeGreaterThan(0);
    expect(tooFaint(lines)).toEqual([]);
    const [alert, body] = [await token(page, "--alert"), await token(page, "--ink")];
    expect(alert, "the token itself has to exist").not.toEqual(body);
    for (const line of lines) expect(line.color, `${lang}: the save-failure line's resolved colour`).toEqual(alert);
    await context.close();
  });
}
