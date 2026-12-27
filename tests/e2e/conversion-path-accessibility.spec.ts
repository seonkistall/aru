import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectQuizStep, openReportTab, quizAction } from "./support/quiz";

/**
 * First accessibility pass on the conversion path (cycle 49). The audit ran at 360x800 on
 * a production build, en and ko, over `/`, `/scan` (intro and ready), `/survey`, `/report`
 * picks and `/care` — Playwright's own APIs and computed styles, no axe and no new
 * dependency. What it found clean, and what this spec therefore does NOT need to defend:
 * 0 interactive controls with no accessible name out of 186 across the 12 screen x locale
 * pairs, 0 of 68 images without `alt` or `aria-hidden`, and 164 keyboard focus stops
 * every one of which had a visible indicator. (0 unlabelled form controls too, but the
 * path holds only 6 of them — the /scan consent checkboxes — so that one is thin.)
 *
 * What it found broken was contrast and one target, and that is what this spec pins.
 *
 * 1. `--plum`, the primary CTA colour, was #e0382c = 4.401:1 on white — under the WCAG 2.2
 *    AA floor of 4.5:1 (SC 1.4.3) in both directions, since contrast is symmetric. 60 of
 *    the 66 failing nodes (of 580 measured) were that one token. Now #d9362b = 4.653:1.
 * 2. `--orange` was #ef8a1f = 2.522:1, under the 3:1 large-text floor, on the 26px step
 *    numerals on `/`. Now #d57b1c = 3.144:1.
 * 3. `/survey`'s "카메라로 다시 살펴보기" link was 18.8px tall. It does NOT fail SC 2.5.8
 *    (24x24 with a Spacing exception: the nearest other target sits 72.9px from a 24px
 *    circle centred on it), but it misses `--tap-min: 44px`, which is this repo's contract
 *    and WCAG 2.5.5 AAA, and it has no sentence around it to claim the Inline exception
 *    the two `/guide/` links on `/` legitimately do.
 *
 * The ratios are computed here from the SAME formula the audit used and WCAG defines
 * (relative luminance, sRGB), against the colours the browser actually resolves — not
 * against the hex literals — so a token indirection that silently stops applying fails.
 *
 * 2026-12 redesign: ink on white replaced both failing tokens, the numbered steps on `/`
 * are gone, and the quiz button is never disabled any more. What is pinned now is the same
 * question on the new screens: the one filled button of each screen, the text on the eight
 * texture colours (which took over from `--orange` as the coloured surface a visitor reads
 * on), the shop links, the re-scan link, and a name on every control of every screen.
 */

// WCAG relative luminance and contrast ratio, from the normative definitions.
const CONTRAST = `(() => {
  const srgb = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = ([r, g, b]) => 0.2126 * srgb(r / 255) + 0.7152 * srgb(g / 255) + 0.0722 * srgb(b / 255);
  // \`color(srgb ...)\` too: Chromium serialises a \`color-mix()\` background that way, and an
  // rgb-only parse skips the layer and measures against the ancestor (cycle 51; ported here
  // by the supervisor from tinted-surface-contrast.regression-35.spec.ts).
  const parse = (s) => {
    const c = /color\\(\\s*srgb\\s+([^)]+)\\)/.exec(s || "");
    if (c) {
      const p = c[1].split(/[\\s\\/]+/).filter(Boolean).map(Number);
      return { rgb: [p[0] * 255, p[1] * 255, p[2] * 255], a: p.length > 3 ? p[3] : 1 };
    }
    const m = /rgba?\\(([^)]+)\\)/.exec(s || "");
    if (!m) return null;
    const p = m[1].split(/[,\\s\\/]+/).filter(Boolean).map(Number);
    return { rgb: [p[0], p[1], p[2]], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => fg.rgb.map((c, i) => c * fg.a + bg[i] * (1 - fg.a));
  const bgOf = (el) => {
    const layers = [];
    let node = el;
    while (node) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
      node = node.parentElement;
    }
    let acc = [255, 255, 255];
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  };
  return (el) => {
    const s = getComputedStyle(el);
    const fg = parse(s.color);
    const bg = bgOf(el);
    const [l1, l2] = [lum(over(fg, bg)), lum(bg)].sort((x, y) => y - x);
    const px = parseFloat(s.fontSize);
    const weight = Number(s.fontWeight) || 400;
    return {
      ratio: (l1 + 0.05) / (l2 + 0.05),
      px,
      weight,
      // WCAG "large scale": 18pt (24px), or 14pt bold (18.66px).
      large: px >= 24 || (px >= 18.66 && weight >= 700),
    };
  };
})()`;

type Contrast = { ratio: number; px: number; weight: number; large: boolean };

const contrastOf = (locator: Locator) =>
  locator.evaluate((element, src) => (eval(src) as (e: Element) => unknown)(element), CONTRAST) as Promise<Contrast>;

/** SC 1.4.3 for the text as it is set: 3:1 when it is large, 4.5:1 when it is not. */
async function expectReadable(locator: Locator, what: string) {
  // The saved language replaces the served page once; an element read during the change is
  // already detached and has no colour at all.
  await expect(locator.page().locator("html")).toHaveAttribute("lang", "ko");
  await expect(locator).toBeVisible();
  const m = await contrastOf(locator);
  expect(m.ratio, `${what}: ${m.ratio.toFixed(3)}:1 at ${m.px}px/${m.weight}`).toBeGreaterThanOrEqual(m.large ? 3 : 4.5);
  return m;
}

const SCAN = { oil: 2, redness: 1, pores: 1, confidence: 0.72, retakeRecommended: false, source: "roi-calibrated" };
const SURVEY = { type: "지성", concerns: ["모공"], category: "토너", budget: 999999, avoid: [], feel: { bare: 3, noon: 2, react: 0 } };

const seed = (page: Page, { scan = null as object | null, survey = null as object | null } = {}) =>
  page.addInitScript(
    ([s, answers, now]) => {
      localStorage.setItem("aru.lang", "ko");
      if (s) sessionStorage.setItem("gyeol_scan", JSON.stringify(s));
      if (!answers) return;
      sessionStorage.setItem("gyeol_survey", JSON.stringify(answers));
      localStorage.setItem("aru_last_result", JSON.stringify({ survey: answers, scan: s, reads: null, ts: now }));
    },
    [scan, survey, Date.now()] as const,
  );

/** /survey, through its three questions about how skin feels, to the one about concerns. */
async function toConcerns(page: Page) {
  await page.goto("/survey");
  for (const step of [1, 2, 3]) {
    await expectQuizStep(page, step);
    await page.getByRole("main").getByRole("group").getByRole("button").first().click();
  }
  await expectQuizStep(page, 4);
}

test.describe("conversion-path accessibility", () => {
  test("the primary CTA text clears WCAG AA contrast on every step to the result", async ({ page }) => {
    await seed(page);
    const primary = async (what: string, locator: Locator) => {
      const m = await expectReadable(locator, what);
      // Set at 16.5px/700, so the floor above was 4.5 and not 3. Asserted, because a size
      // that crossed into "large" would lower it without anyone deciding to.
      expect(m.large, `${what} is large text now`).toBe(false);
    };

    await page.goto("/");
    await primary("/", page.locator("[data-primary-action]"));
    await page.goto("/scan");
    await primary("/scan", page.getByTestId("scan-start"));

    await toConcerns(page);
    await primary("/survey, concerns", quizAction(page));
    await quizAction(page).click();
    await expectQuizStep(page, 5);
    // SC 1.4.3 exempts a disabled control, so a reading taken from one would prove nothing.
    await expect(quizAction(page)).toBeEnabled();
    await primary("/survey, last question", quizAction(page));
    await quizAction(page).click();
    await page.waitForURL("**/report");
    await primary("/report, share", page.getByTestId("type-reveal").getByRole("button").first());
    await primary("/report, products", page.getByTestId("type-reveal").getByRole("button").nth(1));
  });

  test("everything written on the eight texture colours clears its floor", async ({ page }) => {
    await seed(page);
    await page.goto("/");
    const hero = page.locator("main section").first();
    const swatches = hero.getByRole("group").getByRole("button");
    await expect(swatches).toHaveCount(8);
    const seen = new Set<string>();
    for (const swatch of await swatches.all()) {
      const colour = await swatch.evaluate((element) => getComputedStyle(element).backgroundColor);
      await swatch.click();
      // The block fades from one colour to the next; measured half way, it is neither.
      await expect(hero).toHaveCSS("background-color", colour);
      seen.add(colour);
      const name = await swatch.getAttribute("aria-label");
      await expectReadable(hero.getByRole("heading", { level: 1 }), `${name}: headline`);
      for (const line of await hero.locator("p").all()) await expectReadable(line, `${name}: line`);
      await expectReadable(hero.locator('a[href="/scan"]'), `${name}: camera link`);
    }
    expect(seen.size, "eight textures, eight colours").toBe(8);
  });

  /**
   * The case above reads the block's colour. On a short phone the picture of the texture
   * comes down behind the line that names it, and its shadow is darker than the block, so
   * this one reads the pixels: what is really behind each letter, once the letters are gone.
   */
  test("the line over the texture picture clears its floor on a short phone", async ({ browser }) => {
    test.setTimeout(90_000);
    const low: string[] = [];
    for (const [lang, width, height] of [["en", 360, 640], ["ar", 360, 640], ["en", 320, 568]] as const) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
      await context.addInitScript((l) => localStorage.setItem("aru.lang", l), lang);
      const page = await context.newPage();
      await page.goto("/");
      // The saved language replaces the page once its dictionary has loaded; a swatch read
      // during the change is already gone.
      await page.waitForLoadState("networkidle");
      const hero = page.locator("main section").first();
      const line = hero.locator('p[aria-live="polite"]');
      const swatches = hero.getByRole("group").getByRole("button");
      await expect(swatches).toHaveCount(8);
      for (const swatch of await swatches.all()) {
        const colour = await swatch.evaluate((element) => getComputedStyle(element).backgroundColor);
        await swatch.click();
        await expect(hero).toHaveCSS("background-color", colour);
        await hero.locator("img").first().evaluate((image: HTMLImageElement) => image.decode());
        const written = await line.screenshot({ animations: "disabled" });
        const bare = await line.screenshot({ animations: "disabled", style: 'main p[aria-live="polite"], main p[aria-live="polite"] * { color: transparent !important }' });
        const { letters, worst } = await page.evaluate(async ([a, b]) => {
          const pixels = async (png: string) => {
            const image = new Image();
            image.src = `data:image/png;base64,${png}`;
            await image.decode();
            const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
            const context = canvas.getContext("2d")!;
            context.drawImage(image, 0, 0);
            return context.getImageData(0, 0, image.width, image.height).data;
          };
          const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
          const luminance = (d: ArrayLike<number>, k: number) => 0.2126 * linear(d[k]) + 0.7152 * linear(d[k + 1]) + 0.0722 * linear(d[k + 2]);
          const ink = getComputedStyle(document.querySelector('main p[aria-live="polite"]')!).color.match(/[\d.]+/g)!.map(Number);
          const [withText, without] = [await pixels(a), await pixels(b)];
          let letters = 0;
          let worst = Infinity;
          for (let k = 0; k < withText.length; k += 4) {
            const behind = luminance(without, k);
            if (Math.abs(luminance(withText, k) - behind) <= 0.05) continue;
            letters += 1;
            const [light, dark] = [behind, luminance(ink, 0)].sort((x, y) => y - x);
            worst = Math.min(worst, (light + 0.05) / (dark + 0.05));
          }
          return { letters, worst };
        }, [written.toString("base64"), bare.toString("base64")]);
        const what = `${lang} at ${width}x${height}, ${await swatch.getAttribute("aria-label")}`;
        expect(letters, `${what}: no letters found to measure`).toBeGreaterThan(300);
        if (worst < 4.5) low.push(`${what}: ${worst.toFixed(2)}:1`);
      }
      await context.close();
    }
    expect(low, "15px text needs 4.5:1 against what is behind it").toEqual([]);
  });

  test("the merchant out-links on /report and /care clear WCAG AA contrast", async ({ page }) => {
    await seed(page, { survey: SURVEY });
    await page.goto("/report");
    await openReportTab(page, 1);
    // These are the only links on the path that can earn money, so their labels being
    // legible is not a cosmetic property. Neither is the sentence above them.
    const cards = page.getByTestId("product-card");
    await expect(cards.first()).toBeVisible();
    for (const card of await cards.all()) {
      const buy = card.locator('a[href*="/api/out"]');
      expect((await expectReadable(buy, "/report shop link")).large).toBe(false);
      await expectReadable(buy.locator("xpath=preceding-sibling::p[1]"), "/report disclosure");
    }

    await page.goto("/care");
    await page.locator('[aria-controls^="care-merchants-"]').first().click();
    const shops = page.locator('[id^="care-merchants-"]');
    await expect(shops.first().getByRole("button")).not.toHaveCount(1);
    for (const button of await shops.getByRole("button").all()) await expectReadable(button, "/care shop button");
    for (const line of await shops.locator("p, small").all()) await expectReadable(line, "/care disclosure or note");
  });

  test("the /survey re-scan link is a 44px target, and stays reachable by keyboard", async ({ page }) => {
    await seed(page, { scan: SCAN });
    await toConcerns(page);
    const link = page.getByRole("main").locator('a[href="/scan"]');
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box).not.toBeNull();
    // `--tap-min`, read from the page rather than hard-coded, so moving the token moves
    // this assertion with it instead of leaving a stale 44 behind.
    const tapMin = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tap-min")));
    expect(tapMin).toBeGreaterThan(0);
    expect(box!.height, `re-scan link height was ${box!.height} against --tap-min ${tapMin}`).toBeGreaterThanOrEqual(tapMin);
    // A taller hit area must not have cost the underline or the focus ring.
    expect(await link.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain("underline");
    // Reached with Tab, not focus(): the ring belongs to :focus-visible.
    for (let i = 0; i < 20 && !(await link.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    const ring = await link.evaluate((el) => {
      const s = getComputedStyle(el);
      return { width: parseFloat(s.outlineWidth), style: s.outlineStyle };
    });
    expect(ring.style).not.toBe("none");
    expect(ring.width).toBeGreaterThanOrEqual(2);
  });

  test("every interactive control on every consumer screen has an accessible name", async ({ page }) => {
    test.setTimeout(60_000);
    await seed(page, { scan: SCAN, survey: SURVEY });
    // The audit's headline result, held on every screen of the path. `getByRole` computes
    // the accessible name the way a screen reader does, so this cannot drift away from what
    // one actually gets; `page.accessibility` was the obvious tool and is not available —
    // @playwright/test 1.61.1 in this repo has no `page.accessibility`, which the first
    // version of this spec proved with
    // `TypeError: Cannot read properties of undefined (reading 'snapshot')`.
    const ROLES = ["button", "link", "checkbox", "radio", "textbox", "combobox", "tab", "switch", "progressbar", "tablist", "navigation"] as const;
    const expectNamed = async (what: string, atLeast: number) => {
      let total = 0;
      for (const role of ROLES) {
        const all = await page.getByRole(role).count();
        if (all === 0) continue;
        total += all;
        // Anything whose accessible name has a non-space character in it.
        const withName = await page.getByRole(role, { name: /\S/ }).count();
        expect(withName, `${what}: ${all - withName} of ${all} ${role}s have no accessible name`).toBe(all);
      }
      // A row of answers says which question it answers. By attribute: a <details> counts as
      // a group too, and is named by its <summary>.
      for (const group of await page.locator('[role="group"]').all()) await expect(group, `${what}: a group of answers has no name`).toHaveAccessibleName(/\S/);
      // Guard against a page that rendered nothing and passed vacuously.
      expect(total, `${what} should expose interactive roles`).toBeGreaterThanOrEqual(atLeast);
    };

    for (const [path, atLeast] of [["/", 12], ["/scan", 4], ["/care", 12], ["/studio", 6], ["/log", 18], ["/privacy", 12]] as const) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expectNamed(path, atLeast);
    }

    await page.goto("/report");
    for (const index of [0, 1, 2] as const) {
      await openReportTab(page, index);
      await expectNamed(`/report step ${index + 1}`, 12);
    }

    await page.goto("/survey");
    for (const step of [1, 2, 3]) {
      await expectQuizStep(page, step);
      await expectNamed(`/survey question ${step}`, 6);
      await page.getByRole("main").getByRole("group").getByRole("button").first().click();
    }
    await expectQuizStep(page, 4);
    await expectNamed("/survey concerns", 16);
    await quizAction(page).click();
    await expectQuizStep(page, 5);
    await expectNamed("/survey ingredients", 11);
  });
});
