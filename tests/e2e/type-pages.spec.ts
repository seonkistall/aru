import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { finishQuiz } from "./support/quiz";

/**
 * /t/<language>/<type>: what someone sees when a friend sends their result. With their
 * parent /t/<language>, the only pages with an address per language. Whoever opens one has never heard of ARU, so it has
 * to read correctly without JavaScript, in the language of its address.
 */
const HTML_LANG = { ko: "ko", en: "en", ja: "ja", zh: "zh-Hans", ar: "ar" } as const;
const SURVEY = { type: "건성", concerns: [], category: "크림", budget: 999999, avoid: [], feel: { bare: 0, noon: 0, react: 0 } };

const seedResult = (page: Page) =>
  page.addInitScript((survey) => {
    localStorage.setItem("aru.lang", "en");
    localStorage.setItem("aru_last_result", JSON.stringify({ survey, scan: null, reads: null, ts: Date.now() }));
  }, SURVEY);

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  for (const [lang, tag] of Object.entries(HTML_LANG)) {
    test(`the ${lang} page is complete and names its siblings`, async ({ page }) => {
      await page.goto(`/t/${lang}/dew`);
      await expect(page.locator("main")).toHaveAttribute("lang", tag);
      await expect(page.locator("main")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      const text = await page.locator("main").innerText();
      if (lang !== "ko") expect(text).not.toMatch(/[가-힣]/);
      await expect(page.locator('main a[href="/survey"]').first()).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/t/${lang}/dew$`));
      const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((link) => link.getAttribute("hreflang")).sort());
      expect(alternates).toEqual(["ar", "en", "ja", "ko", "x-default", "zh-Hans"]);
      const image = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect(image).toMatch(new RegExp(`/og/${lang}-dew\\.jpg$`));
      expect((await page.request.get(new URL(image!).pathname)).status()).toBe(200);
    });
  }
});

test.describe("the entry page of a language, without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  for (const [lang, tag] of Object.entries(HTML_LANG)) {
    test(`/t/${lang} asks the question in ${lang} and leads to the test and the eight types`, async ({ page }) => {
      await page.goto(`/t/${lang}`);
      const main = page.locator("main");
      await expect(main).toHaveAttribute("lang", tag);
      await expect(main).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      const title = tIn(lang as keyof typeof HTML_LANG, "내 피부는 어떤 제형일까?");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(`${title} | ARU`);
      if (lang !== "ko") expect(await main.innerText()).not.toMatch(/[가-힣]/);
      await expect(main.locator('[data-primary-action="quiz"]')).toHaveAttribute("href", "/survey");
      const types = await main.locator(`a[href^="/t/${lang}/"]`).evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      expect(types).toEqual(Object.keys(TEXTURE_COPY).map((key) => `/t/${lang}/${key}`));
    });
  }
});

test("a language picked in the menu on an entry page moves to that language's address", async ({ page }) => {
  await page.goto("/t/ko");
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("option", { name: "日本語" }).click();
  await page.waitForURL("**/t/ja");
  await expect(page.locator("main")).toHaveAttribute("lang", "ja");
});

test("a type or a language that does not exist is a 404", async ({ page }) => {
  expect((await page.goto("/t/fr"))?.status()).toBe(404);
  expect((await page.goto("/t/en/lava"))?.status()).toBe(404);
  expect((await page.goto("/t/fr/dew"))?.status()).toBe(404);
});

test("the friend's type waits through the quiz and is compared with the visitor's own", async ({ page }) => {
  await page.goto("/t/en/dew?via=friend");
  await expect(page.getByText("Your friend's skin is")).toBeVisible();
  await page.locator('[data-primary-action="quiz"]').click();
  await page.waitForURL("**/survey");
  await finishQuiz(page, { bare: 0, noon: 0, react: 0 });
  await expect(page.getByTestId("type-reveal").getByRole("heading", { level: 1 })).toHaveText("Cream");
  const shelf = page.getByTestId("shared-shelf");
  await expect(shelf).toContainText("Dew");
  await expect(shelf.getByRole("listitem")).toHaveCount(6);
});

// The other half of the exchange: the friend learns how it ended only from the link that
// comes back. It has to carry the visitor's own type and not the one they arrived with, and
// sending it is between the two of them: the address is all there is, and ARU's server is
// told nothing. The result has two such buttons, on the first screen and under the
// comparison, and this visitor's second one says "mine too".
for (const [where, label] of [
  ["on the first screen", "친구에게 보내기"],
  ["under the comparison", "내 결과도 친구에게 보내기"],
] as const) {
  test(`a visitor from a friend's link sends their own type back with the button ${where}`, async ({ page }) => {
    const sheets: ShareData[] = [];
    await page.exposeFunction("openShareSheet", (data: ShareData) => void sheets.push(data));
    await page.addInitScript(() => {
      const { openShareSheet } = window as unknown as { openShareSheet: (data: ShareData) => Promise<void> };
      Object.defineProperty(navigator, "share", { configurable: true, value: (data: ShareData) => openShareSheet(data) });
    });
    const posted: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") posted.push(`${request.method()} ${request.url()}`);
    });

    await page.goto("/t/en/dew?via=friend");
    await page.locator('[data-primary-action="quiz"]').click();
    await page.waitForURL("**/survey");
    await finishQuiz(page, { bare: 0, noon: 0, react: 0 });
    await page.getByRole("button", { name: tIn("en", label), exact: true }).click();

    await expect.poll(() => sheets.length).toBe(1);
    const [sheet] = sheets;
    const sent = new URL(sheet.url!);
    expect(sent.origin).toBe(new URL(page.url()).origin);
    expect(sent.pathname).toBe("/t/en/cream");
    expect(sent.search).toBe("?via=friend");
    expect(sheet.text).toContain(tIn("en", TEXTURE_COPY.cream.line));
    expect(sheet.text).not.toContain(tIn("en", TEXTURE_COPY.dew.name));

    // And the address they sent opens as the page about them.
    await page.goto(sheet.url!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(tIn("en", TEXTURE_COPY.cream.name));
    // Read last, so anything sent after the sheet closed or on the way out is in it.
    expect(posted).toEqual([]);
  });
}

test("a visit from a search engine is not told about a friend and compares nothing", async ({ page }) => {
  await page.goto("/t/en/dew");
  await expect(page.getByText("Your friend's skin is")).toHaveCount(0);
  await page.goto("/survey");
  await finishQuiz(page);
  await expect(page.getByTestId("shared-shelf")).toHaveCount(0);
});

test("someone who already has a result is taken straight to the comparison", async ({ page }) => {
  await seedResult(page);
  await page.goto("/t/en/dew?via=friend");
  await page.locator('[data-primary-action="compare"]').click();
  await page.waitForURL("**/report#together");
  await expect(page.getByTestId("shared-shelf")).toBeInViewport();
});

test("picking a language opens the same type at that language's address", async ({ page }) => {
  await page.goto("/t/en/dew");
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("option", { name: "日本語" }).click();
  await page.waitForURL("**/t/ja/dew");
  await expect(page.locator("main")).toHaveAttribute("lang", "ja");
});
