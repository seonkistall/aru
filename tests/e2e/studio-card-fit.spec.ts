import { expect, test, type Page } from "@playwright/test";
import type { Lang } from "@/lib/i18n/core";
import { tIn } from "@/lib/i18n/server";
import { SITE_HOST } from "@/lib/share-type";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import { axesOf, TEXTURE_KEYS, textureType, type FeelAnswers, type TextureKey } from "@/lib/texture-type";
import { fontsReady } from "./support/fonts";

/**
 * The share card says everything it is meant to say, whole, for every type in every
 * language and both sizes. It is the one image this product puts into a chat, and it is a
 * picture: whatever is cut off, covered or wrong on it stays that way after it is sent.
 *
 * Replaces two guards on the card EDITOR that /studio had before the 2026-12 redesign:
 *  - studio-label-fit: the editor's name and value fields cut their own text in three of
 *    five languages, at a width nobody had looked at.
 *  - studio-row-rename.regression-57: renaming a row could leave a stale fifth row on the
 *    card, and it went into the shared image.
 * There is nothing left to type, so both now hold for the card itself: exactly the words
 * of that type, each once, all of them inside the card, none of them on top of another.
 *
 * What is measured is the ink, not the element box. The name is set at line-height 1 and up
 * to 186px, so its box says nothing about where a "y" ends or how far a Japanese name
 * leans out of its margin. Each drawn line is placed by its own range and measured with the
 * font it is drawn in; checked against the pixels of the rendered card on 2026-12-27
 * (en, ja, zh and ar), the ink box holds every dark pixel and is at most 4px larger.
 */

const LANGS = ["ko", "en", "ja", "zh", "ar"] as const satisfies readonly Lang[];
const SURVEY = { type: "중성", concerns: [], category: "세럼", budget: 999999, avoid: [] } as const;
const FORMATS = [
  { label: "스토리 9:16", width: 360, height: 640 },
  { label: "게시물 3:4", width: 360, height: 480 },
] as const;

// In the card's own pixels (it is always 360 wide; the PNG is three times that). Over all 80
// cards the closest ink comes to an edge is 17.7 (ja バーム) and the closest two lines come
// to each other is 4.2 (ar, the question above the address).
const EDGE = 12;
const GAP = 2;
/** The name is the poster. The smallest of the 80 is 62px (ja) over a 19px line. */
const NAME_TIMES_LINE = 3;

function feelFor(key: TextureKey): FeelAnswers {
  for (const bare of [0, 1, 2, 3] as const) {
    for (const noon of [0, 1, 2, 3] as const) {
      for (const react of [0, 1, 2] as const) {
        const feel = { bare, noon, react };
        if (textureType({ ...SURVEY, concerns: [], feel }).key === key) return feel;
      }
    }
  }
  throw new Error(`no quiz answers lead to ${key}`);
}

type Ink = { what: string; text: string; left: number; right: number; top: number; bottom: number; font: number };

/** Every drawn line of text on the card, and the wordmark, as ink boxes in card pixels. */
async function cardInk(page: Page): Promise<{ width: number; height: number; ink: Ink[] }> {
  await fontsReady(page);
  return page.evaluate(async () => {
    // The name is fitted by a ResizeObserver, once more when a web font lands.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

    const card = document.querySelector<HTMLElement>('[data-testid="share-card"]')!;
    const frame = card.getBoundingClientRect();
    const scale = frame.width / card.offsetWidth;
    const pen = document.createElement("canvas").getContext("2d")!;
    const ink: Ink[] = [];
    const place = (left: number, right: number, top: number, bottom: number) => ({
      left: (left - frame.left) / scale,
      right: (right - frame.left) / scale,
      top: (top - frame.top) / scale,
      bottom: (bottom - frame.top) / scale,
    });

    const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode as Text;
      const element = node.parentElement!;
      const style = getComputedStyle(element);
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      pen.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      pen.direction = style.direction as CanvasDirection;
      pen.textAlign = "left";

      // The node, cut where the browser wrapped it.
      const lines: { from: number; to: number; left: number; top: number }[] = [];
      for (let i = 0; i < node.length; i += 1) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const at = range.getClientRects()[0];
        if (!at) continue;
        const line = lines[lines.length - 1];
        if (line && Math.abs(line.top - at.top) < 2) {
          line.to = i + 1;
          line.left = Math.min(line.left, at.left);
        } else {
          lines.push({ from: i, to: i + 1, left: at.left, top: at.top });
        }
      }
      for (const line of lines) {
        const text = node.data.slice(line.from, line.to).trim();
        const size = pen.measureText(text);
        const baseline = line.top + size.fontBoundingBoxAscent * scale;
        ink.push({
          what: element.closest("h2, p, dt, dd")!.tagName.toLowerCase(),
          text,
          font: parseFloat(style.fontSize),
          ...place(
            line.left - size.actualBoundingBoxLeft * scale,
            line.left + size.actualBoundingBoxRight * scale,
            baseline - size.actualBoundingBoxAscent * scale,
            baseline + size.actualBoundingBoxDescent * scale,
          ),
        });
      }
    }
    const mark = card.querySelector("svg")!.getBoundingClientRect();
    ink.push({ what: "wordmark", text: "aru", font: 0, ...place(mark.left, mark.right, mark.top, mark.bottom) });
    return { width: card.offsetWidth, height: card.offsetHeight, ink };
  });
}

function problems({ width, height, ink }: { width: number; height: number; ink: Ink[] }): string[] {
  const found: string[] = [];
  ink.forEach((a, i) => {
    const room = Math.min(a.left, a.top, width - a.right, height - a.bottom);
    if (room < EDGE) found.push(`"${a.text}" is ${room.toFixed(1)}px from the edge`);
    for (const b of ink.slice(i + 1)) {
      const apart = Math.max(Math.max(a.left, b.left) - Math.min(a.right, b.right), Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
      if (apart < GAP) found.push(`"${a.text}" and "${b.text}" are ${apart.toFixed(1)}px apart`);
    }
  });
  return found;
}

const squash = (text: string) => text.replace(/\s+/g, "");

async function openStudio(page: Page, lang: Lang, key: TextureKey) {
  await page.addInitScript(
    ([l, survey]) => {
      localStorage.setItem("aru.lang", l);
      if (!sessionStorage.getItem("gyeol_survey")) sessionStorage.setItem("gyeol_survey", survey);
    },
    [lang, JSON.stringify({ ...SURVEY, feel: feelFor(key) })] as const,
  );
  await page.goto("/studio");
}

for (const lang of LANGS) {
  test(`every card is whole in ${lang}: eight types, both sizes`, async ({ page }) => {
    await openStudio(page, lang, TEXTURE_KEYS[0]);
    const found: string[] = [];

    for (const key of TEXTURE_KEYS) {
      if (key !== TEXTURE_KEYS[0]) {
        await page.evaluate((survey) => sessionStorage.setItem("gyeol_survey", survey), JSON.stringify({ ...SURVEY, feel: feelFor(key) }));
        await page.reload();
      }
      const card = page.getByTestId("share-card");
      const axes = axesOf(key);
      const copy = TEXTURE_COPY[key];

      for (const format of FORMATS) {
        const chip = page.locator("main").getByRole("button", { name: tIn(lang, format.label), exact: true });
        await chip.click();
        await expect(chip).toHaveAttribute("aria-pressed", "true");

        // The words of this type and no others, each once.
        const shown = await cardInk(page);
        const texts = (what: string) => shown.ink.filter((line) => line.what === what).map((line) => line.text);
        const where = `${lang} ${key} ${format.label}`;
        expect([shown.width, shown.height], where).toEqual([format.width, format.height]);
        expect(squash(texts("h2").join("")), where).toBe(squash(tIn(lang, copy.name)));
        expect(texts("dt"), where).toEqual(AXES.map((axis) => tIn(lang, AXIS_COPY[axis].label)));
        expect(texts("dd"), where).toEqual(AXES.map((axis) => tIn(lang, axes[axis] ? AXIS_COPY[axis].high : AXIS_COPY[axis].low)));
        expect(squash(texts("p").join("")), where).toBe(
          squash([tIn(lang, "내 피부는"), tIn(lang, copy.line), tIn(lang, "내 피부는 어떤 제형일까?"), SITE_HOST].join("")),
        );
        await expect(card.locator(`img[src="/textures/${key}.webp"]`)).toHaveCount(1);

        found.push(...problems(shown).map((problem) => `${key} ${format.label}: ${problem}`));
        const name = Math.min(...shown.ink.filter((line) => line.what === "h2").map((line) => line.font));
        const line = Math.max(...shown.ink.filter((item) => item.what === "p").map((item) => item.font));
        if (name < line * NAME_TIMES_LINE) found.push(`${key} ${format.label}: the name is set at ${name}px beside ${line}px text`);
      }
    }
    expect(found, `${lang}: text off the card, or on top of other text`).toEqual([]);
  });
}

// The other half of studio-label-fit, on the controls that took the editor's place.
for (const width of [320, 360]) {
  for (const lang of LANGS) {
    test(`the card's controls are whole and large enough in ${lang} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openStudio(page, lang, "watergel");
      const controls = page.locator("main button");
      // Two sizes, share, save. Asserted so a page that lost them cannot pass by emptiness.
      await expect(controls).toHaveCount(4);
      await fontsReady(page);

      const report = await controls.evaluateAll((buttons) => ({
        clipped: buttons.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
        small: buttons
          .map((b) => ({ text: b.textContent, box: b.getBoundingClientRect() }))
          .filter(({ box }) => box.width < 44 || box.height < 44)
          .map(({ text, box }) => `${text} ${box.width.toFixed(1)}x${box.height.toFixed(1)}`),
        below: buttons.filter((b) => b.getBoundingClientRect().bottom > window.innerHeight).map((b) => b.textContent),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      expect(report.clipped, `${lang} @${width}: buttons cutting their own text`).toEqual([]);
      expect(report.small, `${lang} @${width}: buttons under the 44px tap contract`).toEqual([]);
      expect(report.below, `${lang} @${width}: the card cannot be shared or saved without scrolling`).toEqual([]);
      expect(report.overflow, `${lang} @${width}: document overflows the viewport`).toBeLessThanOrEqual(0);
    });
  }
}
