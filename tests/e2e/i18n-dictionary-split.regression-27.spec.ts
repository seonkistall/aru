import { test, expect, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

/**
 * Regression 27 — every visitor downloaded all four locale dictionaries.
 *
 * `lib/i18n/core.ts` used to statically import EN, JA, ZH and AR, and
 * `app/page.tsx` imports `t` from it, so the landing page shipped four
 * dictionaries to a visitor who can read one of them. Japanese, Chinese and
 * Arabic are now dynamic `import()`s with a literal path each, so the bytes for
 * a language arrive only when that language is the one on screen.
 *
 * The check is on what the browser actually downloaded, not on the source: it
 * reads the body of every script the page fetched and looks for a string that
 * exists in exactly one dictionary.
 *
 * 2026-12 redesign: a first visit follows the browser's language instead of always
 * English (`firstVisitLang` in lib/i18n.tsx), and the public type pages translate on the
 * server through lib/i18n/server.ts, which imports all four dictionaries and must stay
 * out of the browser. Both are checked here. The needles and the heading are read from
 * the dictionaries, so a wording change does not touch this file.
 */

/** Rendered by /scan only, and different in every dictionary. */
const NEEDLE_KEY = "연결된 카메라를 찾지 못했어요.";
const DICTS = ["en", "ja", "zh", "ar"] as const;
type Loc = (typeof DICTS)[number];

async function fetchedDictionaries(page: Page, saved: string | null, path = "/"): Promise<Set<Loc>> {
  const bodies: Promise<string>[] = [];
  page.on("response", (res) => {
    const type = res.request().resourceType();
    if (type !== "script") return;
    bodies.push(res.text().catch(() => ""));
  });
  if (saved) await page.addInitScript(`try{localStorage.setItem("aru.lang",${JSON.stringify(saved)})}catch{}`);
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const text = (await Promise.all(bodies)).join("\n");
  return new Set(DICTS.filter((loc) => text.includes(tIn(loc, NEEDLE_KEY))));
}

test("the needles tell the four dictionaries apart", () => {
  const needles = DICTS.map((loc) => tIn(loc, NEEDLE_KEY));
  expect(new Set(needles).size).toBe(DICTS.length);
  // An entry that went missing comes back as its Korean key, which the ko bundle has too.
  for (const needle of needles) expect(needle).not.toMatch(/[가-힣]/);
});

/** The landing page's heading, as its message id. */
const HEADING = "오늘 내 얼굴엔 뭘 바를까?";

test("a first visit downloads the English dictionary and no other", async ({ page }) => {
  const seen = await fetchedDictionaries(page, null);
  expect([...seen].sort()).toEqual(["en"]);
});

test("a Korean visitor downloads no ja/zh/ar dictionary", async ({ page }) => {
  const seen = await fetchedDictionaries(page, "ko");
  expect(seen.has("ja")).toBe(false);
  expect(seen.has("zh")).toBe(false);
  expect(seen.has("ar")).toBe(false);
  await expect(page.locator("h1")).toHaveText(HEADING);
});

for (const lang of ["ja", "zh", "ar"] as const) {
  test(`a ${lang} visitor downloads ${lang} and neither of the other two`, async ({ page }) => {
    const seen = await fetchedDictionaries(page, lang);
    const others = (["ja", "zh", "ar"] as const).filter((l) => l !== lang);
    expect(seen.has(lang), `${lang} dictionary was not fetched`).toBe(true);
    for (const other of others) {
      expect(seen.has(other), `${other} dictionary was fetched for a ${lang} visitor`).toBe(false);
    }
  });
}

test.describe("a first visit from a Japanese browser", () => {
  test.use({ locale: "ja-JP" });

  test("reads Japanese and downloads no zh/ar dictionary", async ({ page }) => {
    const seen = await fetchedDictionaries(page, null);
    expect([...seen].sort()).toEqual(["en", "ja"]);
    await expect(page.locator("h1")).toHaveText(tIn("ja", HEADING));
    // The guess is not a choice: nothing is saved until someone picks a language.
    expect(await page.evaluate(() => localStorage.getItem("aru.lang"))).toBeNull();
  });
});

for (const lang of ["en", "ja"] as const) {
  test(`the ${lang} type page is translated on the server and downloads no other dictionary`, async ({ page }) => {
    // No saved language: the address decides, and the four dictionaries the server
    // rendered with (lib/i18n/server.ts) stay on the server.
    const seen = await fetchedDictionaries(page, null, `/t/${lang}/dew`);
    expect([...seen].sort()).toEqual(lang === "en" ? ["en"] : ["en", "ja"]);
  });
}

for (const lang of ["ko", "en", "ja", "zh", "ar"] as const) {
  test(`${lang} settles on its own language with no Korean on screen on the way`, async ({ page }) => {
    // Sample the heading every animation frame from before the app's own scripts
    // run. A provider that switched `currentLang` before the dictionary arrived
    // would paint the Korean message ids for a frame or two and then settle
    // correctly, which an end-state assertion cannot see.
    await page.addInitScript(
      `try{localStorage.setItem("aru.lang",${JSON.stringify(lang)})}catch{}\n` +
        `window.__h1 = [];` +
        `const t0 = performance.now();` +
        `const tick = () => { const h = document.querySelector("h1"); if (h) window.__h1.push(h.innerText);` +
        `  if (performance.now() - t0 < 4000) requestAnimationFrame(tick); };` +
        `requestAnimationFrame(tick);`,
    );
    await page.goto("/");
    await expect(page.locator("h1")).toHaveText(tIn(lang, HEADING));
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", lang === "zh" ? "zh-CN" : lang);
    await expect(html).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    if (lang !== "ko") {
      const body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
      expect(body, `Korean source string left on screen under ${lang}`).not.toMatch(/[가-힣]/);
      await page.waitForTimeout(1500);
      const frames: string[] = await page.evaluate(() => (window as unknown as { __h1: string[] }).__h1);
      expect(frames.length).toBeGreaterThan(10);
      const korean = frames.filter((f) => /[가-힣]/.test(f));
      expect(korean, `Korean painted in ${korean.length} of ${frames.length} sampled frames under ${lang}`).toEqual([]);
    }
  });
}
