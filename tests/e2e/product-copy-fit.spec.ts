import { expect, test, type Page } from "@playwright/test";
import { expectQuizStep, openReportTab, quizAction } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * Every consumer screen in five languages at four widths: no broken character, nothing cut,
 * no sideways scroll, no Korean left in another language.
 *
 * 2026-12 redesign, what changed here:
 * - The screens are the new ones, each in the states a visitor meets: the quiz question by
 *   question, the report step by step, /care with its other shops open, the weekly log
 *   before and after it is answered, both card formats, the shared type page, and the
 *   landing page for someone who comes back.
 * - The colour blocks carry `overflow: hidden`, so a line of text that runs off one of them
 *   makes no scrollbar and the sideways-scroll check cannot see it. `cut` can: it compares
 *   the painted lines of every text with the boxes that would clip them.
 * - A product row shows the Korean pack name on purpose, in an element with lang="ko".
 *   Only that is exempt from the Korean check.
 */
const langs = ["ko", "en", "ja", "zh", "ar"] as const;
type Lang = (typeof langs)[number];
const viewports = [
  { width: 320, height: 800 },
  { width: 360, height: 800 },
  { width: 393, height: 873 },
  { width: 768, height: 1024 },
] as const;
const survey = {
  type: "복합성",
  concerns: ["모공", "유분"],
  budget: 29000,
  avoid: ["향료"],
  category: "토너",
  feel: { bare: 1, noon: 3, react: 1 },
};
const day = 24 * 60 * 60 * 1000;

type FitResult = {
  corrupt: boolean;
  clipped: string[];
  cut: string[];
  overflow: number;
  offenders: Array<{ element: string; text: string; left: number; right: number; width: number }>;
  hangul: string[];
};

async function textFitProblems(page: Page, lang: Lang): Promise<FitResult> {
  await fontsReady(page);
  return page.evaluate((activeLang) => {
    const short = (text: string | null | undefined, max = 120) => text?.trim().replace(/\s+/g, " ").slice(0, max) ?? "";
    // One pixel square is the screen-reader-only pattern: clipped is what it is for.
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 1 && rect.height > 1 && style.display !== "none" && style.visibility !== "hidden";
    };
    const clips = (value: string) => value === "hidden" || value === "clip";
    const scrolls = (value: string) => value === "auto" || value === "scroll";

    const candidates = [...document.querySelectorAll("h1,h2,h3,p,span,b,small,a,button,label,summary,td,th,dt,dd,li,figcaption")].filter(visible);
    const clipped = candidates
      .filter((element) => {
        const style = getComputedStyle(element);
        return (clips(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
          || (clips(style.overflowY) && element.scrollHeight > element.clientHeight + 1);
      })
      .map((element) => short(element.textContent))
      .filter(Boolean);

    const rootWidth = document.documentElement.clientWidth;
    const cut: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const holder = node.parentElement;
      if (!holder || !short(node.textContent) || !visible(holder)) continue;
      // The window that clips this text: the page's width, narrowed by every ancestor that
      // hides what runs over it. A row that scrolls sideways shows the rest when scrolled.
      const clip = { left: 0, right: rootWidth, top: -Infinity, bottom: Infinity };
      let elsewhere = false;
      for (let box: Element | null = holder; box && box !== document.body; box = box.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(box);
        const rect = box.getBoundingClientRect();
        if (scrolls(overflowX) || (clips(overflowX) && rect.width <= 1)) elsewhere = true;
        if (clips(overflowX)) {
          clip.left = Math.max(clip.left, rect.left);
          clip.right = Math.min(clip.right, rect.right);
        }
        if (clips(overflowY)) {
          clip.top = Math.max(clip.top, rect.top);
          clip.bottom = Math.min(clip.bottom, rect.bottom);
        }
      }
      if (elsewhere) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter((line) => line.width > 0);
      // Two pixels up and down: a line's box is a little taller than its line height.
      if (lines.some((line) => line.left < clip.left - 1 || line.right > clip.right + 1 || line.top < clip.top - 2 || line.bottom > clip.bottom + 2)) {
        cut.push(short(node.textContent));
      }
    }

    const overflow = document.documentElement.scrollWidth - rootWidth;
    const containedByScroller = (element: Element) => {
      let parent = element.parentElement;
      while (parent && parent !== document.body) {
        const { overflowX } = getComputedStyle(parent);
        if (scrolls(overflowX) || clips(overflowX)) return true;
        parent = parent.parentElement;
      }
      return false;
    };
    const offenders = overflow > 1
      ? [...document.querySelectorAll("body *")]
        .filter(visible)
        .filter((element) => !containedByScroller(element))
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            element: element.tagName.toLowerCase(),
            text: short(element.textContent, 80),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
          };
        })
        .filter(({ left, right }) => left < -1 || right > rootWidth + 1)
        .slice(0, 8)
      : [];

    const withoutPackNames = (element: Element) => {
      const copy = element.cloneNode(true) as Element;
      copy.querySelectorAll('[lang="ko"]').forEach((pack) => pack.remove());
      return short(copy.textContent);
    };
    const hangul = activeLang === "ko"
      ? []
      : candidates
        .filter((element) => !element.closest('[lang="ko"]'))
        .map(withoutPackNames)
        .filter((text) => /[가-힣]/.test(text));
    return {
      corrupt: document.body.innerText.includes("\uFFFD"),
      clipped: [...new Set(clipped)],
      cut: [...new Set(cut)],
      overflow,
      offenders,
      hangul: [...new Set(hangul)],
    };
  }, lang);
}

for (const lang of langs) {
  test(`${lang}: consumer copy fits every screen at every required width`, async ({ browser }) => {
    test.setTimeout(300_000);
    const failures: Array<{ viewport: string; state: string; result: FitResult }> = [];

    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport });
      await context.addInitScript(({ nextLang, now, dayMs }) => {
        localStorage.setItem("aru.lang", nextLang);
        localStorage.setItem("gyeol_purchases", JSON.stringify([
          { id: "copy-fit-new", sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: now - 7 * dayMs },
          { id: "copy-fit-due", sku_id: "cr1", name: "아토베리어 365 크림", confirmedUse: true, ts: now - 21 * dayMs },
        ]));
      }, { nextLang: lang, now: Date.now(), dayMs: day });
      const page = await context.newPage();

      const open = async (route: string) => {
        await page.goto(route);
        await expect(page.locator("html")).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
        // Several screens draw nothing until the device store is read.
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      };
      const record = async (state: string) => {
        const result = await textFitProblems(page, lang);
        if (result.corrupt || result.clipped.length || result.cut.length || result.overflow > 1 || result.hangul.length) {
          failures.push({ viewport: `${viewport.width}x${viewport.height}`, state, result });
        }
      };

      // Someone who has never been here.
      for (const route of ["/", "/scan", `/t/${lang}`, `/t/${lang}/watergel`, `/t/${lang}/balm?via=friend`, "/care", "/log", "/studio", "/unsubscribe"]) {
        await open(route);
        await record(`${route} first visit`);
      }
      await open("/survey");
      const answers = page.getByRole("main").getByRole("group").getByRole("button");
      for (const step of [1, 2, 3]) {
        await expectQuizStep(page, step);
        await record(`/survey question ${step}`);
        await answers.first().click();
      }
      await expectQuizStep(page, 4);
      await record("/survey question 4");
      for (const chip of [0, 6, 11]) await answers.nth(chip).click();
      await quizAction(page).click();
      await expectQuizStep(page, 5);
      await answers.first().click();
      await record("/survey question 5");

      // Someone with a result.
      await page.evaluate((value) => {
        sessionStorage.clear();
        sessionStorage.setItem("gyeol_survey", JSON.stringify(value));
      }, survey);
      await open("/report");
      await expect(page.getByTestId("type-reveal")).toBeVisible();
      await record("/report type");
      for (const index of [1, 2] as const) {
        await openReportTab(page, index);
        for (const summary of await page.getByRole("main").locator("summary").all()) await summary.click();
        await record(`/report tab ${index}, details open`);
      }

      await open("/care");
      await expect(page.getByTestId("care-product").first()).toBeVisible();
      for (const toggle of await page.locator('[aria-controls^="care-merchants-"]').all()) await toggle.click();
      await record("/care, other shops open");

      await open("/checkin");
      await expect(page.getByRole("main").getByRole("group")).toHaveCount(3);
      await record("/checkin, one due and one waiting");

      await open("/log");
      await expect(page.getByTestId("shelf-item")).toHaveCount(2);
      await record("/log, not answered");
      for (const question of [0, 1, 2]) await page.getByRole("main").getByRole("group").nth(question).getByRole("button").nth(1).click();
      await expect(page.getByTestId("week-result")).toBeVisible();
      await record("/log, answered");
      await page.evaluate((week) => {
        const [row] = JSON.parse(localStorage.getItem("aru_skin_log_v1") ?? "[]");
        localStorage.setItem("aru_skin_log_v1", JSON.stringify([5, 4, 3, 1, 0].map((ago) => ({ ...row, shine: ago > 2 ? 2 : 1, ts: row.ts - ago * week }))));
      }, 7 * day);
      await open("/log");
      await expect(page.getByTestId("week-chart")).toBeVisible();
      await expect(page.getByTestId("before-after").first()).toBeVisible();
      await record("/log, six weeks");

      await open("/");
      await expect(page.getByTestId("return-banner")).toBeVisible();
      await record("/ coming back");

      await open("/studio");
      const formats = page.getByRole("main").getByRole("group").getByRole("button");
      await expect(formats).toHaveCount(2);
      for (const index of [0, 1]) {
        await formats.nth(index).click();
        await expect(formats.nth(index)).toHaveAttribute("aria-pressed", "true");
        await record(`/studio format ${index}`);
      }

      await open("/privacy");
      await record("/privacy");
      await page.locator("#delete button").click();
      await expect(page.locator("#delete h3").first()).toBeFocused();
      await record("/privacy, delete asked");

      await context.close();
    }

    expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
  });
}
