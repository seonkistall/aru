import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectQuizStep } from "./support/quiz";

// Regression: ISSUE — decorative forward arrows (SVG strokes and literal →
// glyphs) stayed pointing right under Arabic RTL, so the journey arrows on
// home/report pointed backwards against the reading direction.
// Found by the 2026-07-20 polish loop on the Arabic surface.
//
// 2026-12 redesign: FlowSteps and its arrows are gone. Every arrow left is <ArrowIcon>
// (app/components/brand.tsx), an SVG that `html[dir="rtl"] .aru-dir-arrow` turns round, and
// it sits on the one button each screen wants pressed. So this drives every screen that
// draws one. Two more ways to point backwards came with the redesign and are held here:
// the shared type page, whose direction is its address and not the app's language, and the
// quiz, where the next question slides in.
//
// Assertions use toHaveCSS (auto-retrying) rather than a single evaluate():
// LanguageProvider remounts the subtree on language change, so a one-shot
// computed-style read races the remount and intermittently sees "none".

const MIRRORED = "matrix(-1, 0, 0, 1, 0, 0)";
/** An arrow typed into a sentence cannot be turned round by the stylesheet. */
const TYPED_ARROW = /[←→⇐⇒➔➜⟵⟶]/;

const SURVEY = { type: "복합성", concerns: [], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };
const LAST_QUESTION = { bare: 1, noon: 3, react: 1, concerns: [], avoid: [], step: 4 };

const SCREENS: { path: string; session?: Record<string, object>; name: string }[] = [
  { name: "home", path: "/" },
  { name: "the quiz's last question", path: "/survey", session: { aru_survey_draft_v1: LAST_QUESTION } },
  { name: "the result", path: "/report", session: { gyeol_survey: SURVEY } },
  { name: "the shops", path: "/care", session: { gyeol_survey: SURVEY } },
  { name: "the image screen without a result", path: "/studio" },
];

type Lang = "ar" | "en";

async function open(browser: Browser, lang: Lang, path: string, session: Record<string, object> = {}) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(
    ([l, values]) => {
      localStorage.setItem("aru.lang", l as string);
      for (const [key, value] of Object.entries(values as Record<string, object>)) sessionStorage.setItem(key, JSON.stringify(value));
    },
    [lang, session] as const,
  );
  const page = await context.newPage();
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  return { context, page };
}

async function expectArrows(page: Page, transform: string) {
  const arrows = page.locator(".aru-dir-arrow");
  await expect(arrows.first()).toHaveCSS("transform", transform);
  for (let i = 0; i < await arrows.count(); i += 1) await expect(arrows.nth(i)).toHaveCSS("transform", transform);
  expect(await page.locator("main").innerText()).not.toMatch(TYPED_ARROW);
}

for (const { name, path, session } of SCREENS) {
  test(`forward arrows mirror under Arabic RTL: ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "ar", path, session);
    await expectArrows(page, MIRRORED);
    await context.close();
  });

  test(`forward arrows stay unmirrored in LTR: ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "en", path, session);
    await expectArrows(page, "none");
    await context.close();
  });
}

/**
 * /t/<language>/<type> is written in the language of its address, whatever the visitor's app
 * is set to, and `<main dir>` says so. The arrow has to read that and not `<html dir>`: the
 * sender's Arabic page is opened by a friend whose app is in English, and everyone gets the
 * served page before the script has run.
 */
const SHARED: { name: string; path: string; saved?: Lang; js: boolean; transform: string }[] = [
  { name: "the Arabic page in an Arabic app", path: "/t/ar/jelly", saved: "ar", js: true, transform: MIRRORED },
  { name: "the Arabic page in an English app", path: "/t/ar/jelly", saved: "en", js: true, transform: MIRRORED },
  { name: "the English page in an Arabic app", path: "/t/en/jelly", saved: "ar", js: true, transform: "none" },
  { name: "the Arabic page as served, before any script", path: "/t/ar/jelly", js: false, transform: MIRRORED },
];

for (const { name, path, saved, js, transform } of SHARED) {
  test(`the shared type page's arrow follows the page: ${name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, javaScriptEnabled: js });
    if (saved) await context.addInitScript((l) => localStorage.setItem("aru.lang", l), saved);
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.locator("main")).toHaveAttribute("dir", path.startsWith("/t/ar") ? "rtl" : "ltr");
    if (saved) await expect(page.locator("html")).toHaveAttribute("lang", saved);
    await expectArrows(page, transform);
    await context.close();
  });
}

// The next question slides in over 18px. It has to come from where reading goes on to, which
// is the left in Arabic; app/globals.css has `--enter-from` for it.
for (const lang of ["en", "ar"] as const) {
  test(`the next question slides in from the reading end under ${lang}`, async ({ browser }) => {
    const { context, page } = await open(browser, lang, "/survey");
    await expectQuizStep(page, 1);
    await page.locator("main").getByRole("group").getByRole("button").first().click();
    await expectQuizStep(page, 2);
    const startsAt = await page.locator("main h1").evaluate((heading) => {
      const moving = heading.parentElement as HTMLElement;
      const animation = moving.getAnimations().find((a) => (a as CSSAnimation).animationName === "aru-enter");
      if (!animation) return null;
      animation.pause();
      animation.currentTime = 0;
      return new DOMMatrix(getComputedStyle(moving).transform).m41;
    });
    expect(startsAt, "the question should enter with the aru-enter animation").not.toBeNull();
    expect(Math.sign(startsAt!), `the question entered from ${startsAt}px`).toBe(lang === "ar" ? -1 : 1);
    await context.close();
  });
}
