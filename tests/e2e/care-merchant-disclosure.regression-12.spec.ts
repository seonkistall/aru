import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { fontsReady } from "./support/fonts";

/**
 * `/care` is the product's second commerce surface — it is reachable from the nav on
 * every page, its merchant buttons are the same `/api/out` links `/report` uses, and it
 * had no browser-level coverage of any kind.
 *
 * The defect this pins: the "다른 판매처 보기" disclosure named a panel that CONTAINED
 * it. `aria-controls={merchantPanelId}` pointed at the grid the toggle itself was a
 * child of, so a screen-reader user following the relationship from the button landed
 * on a region whose contents included the button they had just left. Confirmed in
 * Chromium at 360px in all five locales before the fix (`containsToggle=true`, five of
 * five). The fix moves the toggle out to be the panel's sibling; two nested grids with
 * the same 7px gap render identically to the single grid they replace, measured
 * collapsed and expanded — every button's x, y, width and height unchanged.
 *
 * The rest of the file is the layout coverage `/care` never had. It found nothing on
 * the day it was written (overflow 0 and no control under 44px in any locale), which is
 * worth having as a guard rather than as a note.
 *
 * REDESIGN, 2026-12. The toggle now sits under one shop button per product, and the panel it
 * names holds the shops grouped by kind, each group under its own disclosure sentence: the
 * web search pays nobody, and the marketplaces may one day pay ARU, so one sentence cannot
 * stand for both. Which group comes first depends on the language (lib/shop-link.ts). The
 * relationship, the growth and the 44px sweep are held as before, the sweep now with every
 * panel open as well as shut, because the other shops only exist open.
 */

const survey = { type: "복합성", concerns: ["모공", "유분"], budget: 25000, avoid: [], category: "토너" };
const languages = ["ko", "en", "ja", "zh", "ar"] as const;

async function openCare(page: Page, lang: string) {
  await page.addInitScript(([l, s]) => {
    localStorage.setItem("aru.lang", l as string);
    sessionStorage.setItem("gyeol_survey", s as string);
    // The shop buttons call window.open. Record the argument instead, so no shop is reached.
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
  // Structural rather than by label: the toggle's copy is translated, and this
  // helper is used by the locale sweep below.
  //
  // Deliberately NOT `page.locator("button[aria-controls]").first().waitFor()`, which
  // is what stood here and what cost cycle 54 a red gate. Playwright's CSS engine
  // pierces open shadow roots; `next dev` mounts a `<nextjs-portal>` whose shadow root
  // holds exactly one button, `#next-logo[aria-controls="nextjs-dev-tools-menu"]`, and
  // it is on the page ~100ms before this route paints its cards. In that window the
  // overlay's button is the only match, so the wait passes over a light DOM that still
  // holds none — and every read below is `document.querySelectorAll`, which does not
  // cross a shadow boundary. Wait on the DOM those reads use instead, and require each
  // named panel to exist and the count to hold still, so nothing is read mid-render.
  await page.waitForFunction(
    (stableMs) => {
      const toggles = Array.from(document.querySelectorAll("button[aria-controls]"));
      const w = window as unknown as { __careToggles?: { n: number; since: number } };
      const ready =
        toggles.length > 0 &&
        toggles.every((toggle) => document.getElementById(toggle.getAttribute("aria-controls") ?? ""));
      if (!ready) {
        w.__careToggles = undefined;
        return false;
      }
      const now = performance.now();
      if (!w.__careToggles || w.__careToggles.n !== toggles.length) {
        w.__careToggles = { n: toggles.length, since: now };
        return false;
      }
      return now - w.__careToggles.since >= stableMs;
    },
    250,
    { timeout: 30_000 }
  );
}

test("the merchant disclosure does not name a panel that contains it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openCare(page, "ko");

  const structure = await page.evaluate(() => {
    const toggles = Array.from(document.querySelectorAll("button[aria-controls]"));
    return toggles.map((toggle) => {
      const id = toggle.getAttribute("aria-controls")!;
      const panel = document.getElementById(id);
      return {
        id,
        panelExists: Boolean(panel),
        containsToggle: panel ? panel.contains(toggle) : true,
        merchantButtons: panel ? panel.querySelectorAll("button").length : -1,
        expanded: toggle.getAttribute("aria-expanded"),
      };
    });
  });

  expect(structure.length, "no merchant disclosure rendered; the fixture reached the wrong page").toBeGreaterThan(0);
  for (const row of structure) {
    expect(row.panelExists, `aria-controls="${row.id}" names no element`).toBe(true);
    expect(
      row.containsToggle,
      `aria-controls="${row.id}" names a panel that contains its own toggle: a disclosure cannot control a region it is inside`
    ).toBe(false);
    expect(row.expanded, `${row.id} starts collapsed`).toBe("false");
    expect(row.merchantButtons, `${row.id} collapsed holds one merchant and no toggle`).toBe(1);
  }
});

const SHOP_SENTENCES = [
  "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
  "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.",
];
const SEARCH_SENTENCE = "웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.";

for (const { lang, order } of [
  { lang: "ko", order: [["oliveyoung", "naver-shopping", "coupang"], ["global-search"]] },
  { lang: "en", order: [["global-search"], ["oliveyoung", "naver-shopping", "coupang"]] },
] as const) {
  test(`expanding the disclosure changes the panel it names, and nothing else, in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openCare(page, lang);

    // By relationship and not by label: these are the only toggles on the page.
    const shut = page.locator('main button[aria-controls][aria-expanded="false"]');
    const products = await shut.count();
    const panelId = await shut.first().getAttribute("aria-controls");
    const shutLabel = await shut.first().textContent();
    await shut.first().click();

    const open = page.locator('main button[aria-controls][aria-expanded="true"]');
    await expect(open).toHaveCount(1);
    await expect(open).toHaveAttribute("aria-controls", panelId!);
    expect(await open.textContent(), "the open toggle still offers to open").not.toBe(shutLabel);
    // The other products stay shut.
    await expect(shut).toHaveCount(products - 1);

    const panel = page.locator(`#${panelId}`);
    await expect(panel.getByRole("button"), "expanding did not add the other shops to the controlled panel").toHaveCount(4);
    await expect(panel.locator("button[aria-controls]"), "the expanded panel swallowed its own toggle").toHaveCount(0);

    // Every group of shops under its own sentence, and under no other: one sentence, first in
    // the group, true of every shop in it.
    const groups = panel.locator(":scope > div");
    await expect(groups).toHaveCount(order.length);
    for (const [i, merchants] of order.entries()) {
      const group = groups.nth(i);
      const sentence = group.locator(":scope > p");
      await expect(sentence).toHaveCount(1);
      expect(await group.evaluate((el) => el.firstElementChild?.tagName), `${lang}: group ${i + 1} opens with its sentence`).toBe("P");
      const allowed = (merchants as readonly string[]).includes("global-search") ? [SEARCH_SENTENCE] : SHOP_SENTENCES;
      expect(allowed.map((key) => tIn(lang, key)), `${lang}: the sentence over ${merchants.join(", ")}`).toContain(await sentence.textContent());

      await page.evaluate(() => { (window as unknown as { __aruOpened: string[] }).__aruOpened.length = 0; });
      for (const button of await group.getByRole("button").all()) await button.click();
      const opened = await page.evaluate(() => (window as unknown as { __aruOpened: string[] }).__aruOpened);
      expect(opened.map((href) => new URL(href, "http://aru.test").searchParams.get("merchant")), `${lang}: the shops under that sentence`).toEqual([...merchants]);
    }

    await open.click();
    await expect(shut).toHaveCount(products);
    await expect(panel.getByRole("button")).toHaveCount(1);
  });
}

test("/care fits 360px and keeps every control tappable in all five locales", async ({ browser }) => {
  test.setTimeout(180_000);
  const failures: string[] = [];
  for (const lang of languages) {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page = await context.newPage();
    await openCare(page, lang);
    await fontsReady(page);
    const measure = (state: string) => page.evaluate((locale) => {
      const problems: string[] = [];
      const doc = document.documentElement;
      const overflow = Math.max(0, doc.scrollWidth - doc.clientWidth);
      if (overflow > 0) problems.push(`${locale} document overflows by ${overflow}px`);
      document.querySelectorAll("main button, main a").forEach((el) => {
        const r = el.getBoundingClientRect();
        const label = (el.textContent || "").trim().slice(0, 24);
        if (r.height < 44) problems.push(`${locale} "${label}" is ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        if (r.left < -0.5 || r.right > doc.clientWidth + 0.5) {
          problems.push(`${locale} "${label}" spans ${r.left.toFixed(1)}..${r.right.toFixed(1)} outside 0..${doc.clientWidth}`);
        }
      });
      return problems;
    }, `${lang} ${state}`);
    failures.push(...(await measure("shut")));
    for (const toggle of await page.locator('main button[aria-controls][aria-expanded="false"]').all().then((all) => all.reverse())) await toggle.click();
    await expect(page.locator('main button[aria-controls][aria-expanded="false"]')).toHaveCount(0);
    failures.push(...(await measure("open")));
    await context.close();
  }
  expect(failures, "controls under the 44px tap contract, or clipped, on /care").toEqual([]);
});
