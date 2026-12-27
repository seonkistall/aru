import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import type { Lang } from "@/lib/i18n/core";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { fontsReady } from "./support/fonts";

/**
 * Regression: the first screen of /report is not left half drawn on a small phone.
 *
 * Measured 2026-09-25 at 360x800 on the unfixed tree. The title row was a text column and
 * a 60px mascot; the column took its max-content width, and the mascot was shrunk to width
 * 0 and laid out off the screen under `en` and `ar`, two of five locales.
 *
 * 2026-12 redesign: that header, its mascot and the step rail are gone. The first screen is
 * now the result itself (the tabs, the type's name, the texture, "send to a friend" and
 * "see products"), and what can go wrong is the height: the two buttons are what the screen
 * is for, and the tab bar lies over whatever reaches below its top edge. So this checks
 * that all of it is above the tab bar, and, as before, inside the page's side margins, at
 * 360x640 (the smallest phone the layout is drawn for), 360x800 and 390x664 (an iPhone
 * with Safari's bars showing).
 *
 * The type is Melting Balm: the longest name in every language, and in English a line under
 * it that wraps to two rows, which makes its block as tall as any of the eight.
 */
const SURVEY = { type: "민감성", concerns: [], category: "크림", budget: 999999, avoid: [], feel: { bare: 0, noon: 0, react: 2 } };
const LANGS: Lang[] = ["ko", "en", "ja", "zh", "ar"];
const SCREENS = [
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 664 },
];
const GUTTER = 20;
// Text rows end on fractions of a pixel; anything a person could see is far more than this.
const SUBPIXEL = 0.5;

async function openResult(page: Page, lang: Lang) {
  // The texture settles in from scale(1.09); a visitor who asked for less motion gets the
  // resting layout at once, which is the one measured here.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ([survey, l]) => {
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", JSON.stringify(survey));
    },
    [SURVEY, lang] as const,
  );
  await page.goto("/report");
  await expect(page.getByTestId("type-reveal").getByRole("heading", { level: 1 })).toHaveText(tIn(lang, TEXTURE_COPY.balm.name));
  await fontsReady(page);
}

for (const screen of SCREENS) {
  test.describe(`${screen.width}x${screen.height}`, () => {
    test.use({ viewport: screen });
    for (const lang of LANGS) {
      test(`the type, both buttons and the tabs are on the first screen under ${lang}`, async ({ page }) => {
        await openResult(page, lang);
        const reveal = page.getByTestId("type-reveal");
        const parts = {
          tabs: page.getByRole("tablist"),
          "type name": reveal.getByRole("heading", { level: 1 }),
          texture: reveal.locator("img"),
          "send to a friend": reveal.getByRole("button", { name: tIn(lang, "친구에게 보내기") }),
          "see products": reveal.getByRole("button", { name: tIn(lang, "나에게 맞는 제품 보기") }),
        };
        const bar = (await page.getByRole("navigation").boundingBox())!;
        expect(Math.round(bar.y + bar.height), "the tab bar sits on the bottom edge").toBe(screen.height);

        const outside: string[] = [];
        for (const [name, part] of Object.entries(parts)) {
          const box = (await part.boundingBox())!;
          if (box.y < 0 || box.y + box.height > bar.y + SUBPIXEL) {
            outside.push(`${name} spans ${box.y.toFixed(1)}-${(box.y + box.height).toFixed(1)}, the tab bar starts at ${bar.y}`);
          }
          if (box.x < GUTTER - SUBPIXEL || box.x + box.width > screen.width - GUTTER + SUBPIXEL) {
            outside.push(`${name} spans ${box.x.toFixed(1)}-${(box.x + box.width).toFixed(1)} across a ${screen.width}px screen`);
          }
        }
        expect(outside).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(screen.width);
      });
    }

    // Where the browser has no share sheet the link is copied, and one line under the
    // buttons is all that says so. Nobody scrolls to look for it.
    test("the line that says the link was copied is on the first screen too", async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
      });
      await openResult(page, "en");
      await page.getByTestId("type-reveal").getByRole("button", { name: tIn("en", "친구에게 보내기") }).click();
      const note = page.getByRole("status");
      await expect(note).toHaveText(tIn("en", "링크를 복사했어요. 원하는 곳에 붙여 넣어 주세요."));
      const [line, bar] = [(await note.boundingBox())!, (await page.getByRole("navigation").boundingBox())!];
      expect(line.y + line.height, `the line ends below the top of the tab bar (${bar.y})`).toBeLessThanOrEqual(bar.y + SUBPIXEL);
    });
  });
}
