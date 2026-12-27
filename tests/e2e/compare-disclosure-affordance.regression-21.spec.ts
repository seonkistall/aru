import { expect, test, type Locator } from "@playwright/test";
import { openReportTab } from "./support/quiz";

/**
 * Regression: the "추천 제품 비교" row on /report's picks step is a `<details>`, and
 * nothing on screen said so. Its `<summary>` is `display: flex`, which is exactly the
 * case where Chromium paints no `::marker`, and the inline style also set
 * `listStyle: "none"`. So the one control that lets a user compare the three picks
 * before choosing which to buy rendered as a caption sitting above the buy buttons.
 *
 * Measured before the fix, on a production build at 360x800 on the picks step:
 *   summary text      "추천 제품 비교예산대, 용량, 주요 성분을 비교해 보세요."
 *   display           flex
 *   list-style-type   none
 *   child spans       2          (the label and the hint — no glyph of any kind)
 *
 * The fix is `.aru-details-marker` (app/globals.css), drawing ↓ when shut and ↑ when
 * open, driven off `details[open]` so the glyph cannot disagree with the panel. It is
 * the same affordance /care's merchant expander already carries, and it is vertical,
 * so unlike the forward arrows it needs no RTL mirroring — the flex row puts it at the
 * inline end by itself.
 *
 * REDESIGN, 2026-12. The glyph is gone and the marker is drawn: a 10px box with two borders,
 * turned so that its corner points down when the row is shut and up when it is open, still
 * driven off `details[open]`. The products step has two kinds of these rows now, the
 * comparison and the ingredients on every card, and both summaries are flex rows with the
 * browser's own marker switched off, so both are held here. What is measured is what the
 * eye gets: two painted sides, and the way their corner points.
 */

const SURVEY = '{"type":"지성","concerns":["모공"],"budget":30000,"avoid":[],"category":"토너"}';

/** What the row looks like to somebody who has not touched it. */
const rowState = (details: Locator) =>
  details.evaluate((el) => {
    const summary = el.querySelector("summary")!;
    const marker = summary.querySelector(".aru-details-marker");
    const row = summary.getBoundingClientRect();
    const rtl = getComputedStyle(document.documentElement).direction === "rtl";
    const base = { open: (el as HTMLDetailsElement).open, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    if (!marker) return { ...base, painted: false, points: "nowhere", atInlineEnd: false };
    const box = marker.getBoundingClientRect();
    const style = getComputedStyle(marker);
    const side = (name: "Top" | "Right" | "Bottom" | "Left") =>
      style[`border${name}Style`] === "solid" && parseFloat(style[`border${name}Width`]) >= 1 && style[`border${name}Color`] !== "rgba(0, 0, 0, 0)";
    // The corner the two drawn sides meet in, before the transform, and where it ends up.
    const corner = { x: side("Right") ? 1 : side("Left") ? -1 : 0, y: side("Bottom") ? 1 : side("Top") ? -1 : 0 };
    const m = new DOMMatrix(style.transform);
    const x = m.a * corner.x + m.c * corner.y;
    const y = m.b * corner.x + m.d * corner.y;
    const steep = Math.abs(y) > 10 * Math.abs(x);
    return {
      ...base,
      painted: box.width >= 8 && box.height >= 8 && style.visibility === "visible" && Number(style.opacity) > 0 && corner.x !== 0 && corner.y !== 0,
      points: !steep ? "sideways" : y > 0 ? "down" : "up",
      // Where the marker sits in the row, in reading order.
      atInlineEnd: rtl ? box.left - row.left < 20 : row.right - box.right < 20,
    };
  });

for (const lang of ["ko", "en", "ar"] as const) {
  test(`the rows that open on the products step show that they do, under ${lang}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    await context.addInitScript(
      ([l, survey]) => {
        localStorage.setItem("aru.lang", l);
        sessionStorage.setItem("gyeol_survey", survey);
      },
      [lang, SURVEY] as const,
    );
    const page = await context.newPage();
    await page.goto("/report");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await openReportTab(page, 1);

    const compare = page.locator("details").filter({ has: page.locator("table") });
    await expect(compare, "one row compares the products").toHaveCount(1);
    const cards = page.getByTestId("product-card");
    await expect(cards).toHaveCount(3);
    const rows: [string, Locator, Locator][] = [
      ["the comparison", compare, compare.locator("table")],
      ["a card's ingredients", cards.first().locator("details"), cards.first().locator("details ul")],
    ];
    // Nothing else on this step opens, so nothing is left out of the check.
    await expect(page.locator("main details")).toHaveCount(1 + 3);

    for (const [name, details, content] of rows) {
      await expect(details.locator("summary")).toBeVisible();
      await expect(content).toBeHidden();
      expect(await rowState(details), `${name}, shut`).toEqual({ open: false, painted: true, points: "down", atInlineEnd: true, pageOverflow: 0 });

      await details.locator("summary").click();
      await expect(content).toBeVisible();
      // Driven off details[open], so the marker cannot disagree with the panel.
      expect(await rowState(details), `${name}, open`).toEqual({ open: true, painted: true, points: "up", atInlineEnd: true, pageOverflow: 0 });
    }

    await context.close();
  });
}
