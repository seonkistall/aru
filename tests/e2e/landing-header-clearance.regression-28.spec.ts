import { test, expect } from "@playwright/test";
import { fontsReady } from "./support/fonts";

/**
 * Regression 28 — the landing header's tagline ran into the ARU wordmark.
 *
 * `app/page.tsx`'s header reserved space for the fixed language pill with
 * `paddingInlineEnd` and nothing else, so `justify-between` handed the tagline
 * every remaining pixel and the two boxes abutted at exactly 0px. Measured at
 * 360x800 on a production build, the painted first line came within 1.7px of
 * the wordmark in ar and 4.4px in zh. The reservation is now 106px with a 12px
 * column gap, which keeps the tagline box the same width (155.3px) and moves
 * every line away from the wordmark.
 *
 * Two floors, because the fix trades one clearance for the other: the gap to
 * the wordmark must not shrink, and the reservation must still clear the pill.
 *
 * 2026-12 redesign: the tagline is gone, and so is the callout over the mascot that
 * tests/e2e/landing-callout-clearance.regression-11.spec.ts kept off it; that file went with
 * them. The two ways to collide are still there. Every screen now has one header with the
 * wordmark and the language button, and on a coloured screen the block slides up behind it
 * (`.under-header`), with the page's own heading or the report's tabs right underneath. So
 * this holds the language button against every heading and everything that can be pressed,
 * on the three screens that open on a colour, in five languages and at three phone widths.
 */

const LANGS = ["ko", "en", "ja", "zh", "ar"] as const;
const WIDTHS = [320, 360, 390];
const GAP_MIN = 12;

const SURVEY = { type: "복합성", concerns: [], category: "토너", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 0 } };

for (const lang of LANGS) {
  test(`${lang}: the language button touches no heading or control on /, /report and /t`, async ({ browser }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.addInitScript(
      ([l, survey]) => {
        localStorage.setItem("aru.lang", l);
        sessionStorage.setItem("gyeol_survey", survey);
      },
      [lang, JSON.stringify(SURVEY)] as const,
    );
    const page = await context.newPage();

    for (const path of ["/", "/report", `/t/${lang}/watergel?via=friend`]) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        // Since ja/zh/ar are a dynamic import(), LanguageProvider first renders English and
        // remounts the subtree when the chunk lands; `html[lang]` says that it has.
        await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
        await expect(page.locator("main .under-header h1, main .under-header h2").first()).toBeVisible();
        await fontsReady(page);
        const where = `${path} at ${width}px`;

        const m = await page.evaluate(() => {
          const button = document.querySelector('button[aria-label="Language"]') as HTMLElement;
          const pill = button.getBoundingClientRect();
          const wordmark = (document.querySelector("header .wordmark svg") as Element).getBoundingClientRect();
          const near: string[] = [];
          let compared = 0;
          for (const el of document.querySelectorAll<HTMLElement>("h1, h2, h3, button, a, input, [role=tab]")) {
            if (button.contains(el) || !el.checkVisibility({ visibilityProperty: true }) || el.closest(".sr-only")) continue;
            compared += 1;
            // A heading's box is as wide as the page, so its lines are what counts.
            const range = document.createRange();
            range.selectNodeContents(el);
            const boxes = /^H\d$/.test(el.tagName) ? [...range.getClientRects()] : [el.getBoundingClientRect()];
            for (const box of boxes) {
              const across = Math.min(pill.right, box.right) - Math.max(pill.left, box.left);
              const down = Math.min(pill.bottom, box.bottom) - Math.max(pill.top, box.top);
              if (across > 0.5 && down > 0.5) near.push(`${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}" by ${across.toFixed(1)}x${down.toFixed(1)}`);
            }
          }
          const rtl = document.documentElement.dir === "rtl";
          return {
            near,
            compared,
            gap: rtl ? wordmark.left - pill.right : pill.left - wordmark.right,
            pill: { left: pill.left, right: pill.right, width: pill.width },
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          };
        });

        expect(m.compared, `${where}: hardly anything to compare with`).toBeGreaterThanOrEqual(5);
        expect(m.pill.width, `${where}: the language button has no width`).toBeGreaterThanOrEqual(44);
        expect(m.near, `${where}: the language button lies on something`).toEqual([]);
        expect(m.gap, `${where}: the language button is ${m.gap}px from the wordmark`).toBeGreaterThanOrEqual(GAP_MIN);
        expect(m.pill.left, `${where}: the language button leaves the screen`).toBeGreaterThanOrEqual(0);
        expect(m.pill.right, `${where}: the language button leaves the screen`).toBeLessThanOrEqual(width);
        expect(m.scrollWidth, `${where} scrolls sideways`).toBe(m.clientWidth);
      }
    }
    await context.close();
  });
}
