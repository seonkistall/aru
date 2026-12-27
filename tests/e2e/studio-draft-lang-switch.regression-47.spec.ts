import { expect, test, type Page } from "@playwright/test";
import type { Lang } from "@/lib/i18n/core";
import { tIn } from "@/lib/i18n/server";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import type { TextureKey } from "@/lib/texture-type";

/**
 * Regression: a language switch on `/studio` threw away what the visitor had chosen for
 * the card.
 *
 * `LanguageProvider` remounts the whole subtree under `key={active}`
 * (`lib/i18n.tsx`), so every piece of React state goes with the discarded tree.
 * `/studio` held the headline and the four read rows in `useState` alone and wrote
 * nothing anywhere, so a visitor who changed the language mid-edit got the English
 * preset back instead of their own words. Measured on a production build at 360x800
 * through the real picker: a headline typed as `내 피부, 오늘은 최고` came back as
 * `Calm and\ncomfortable texture` on the tap to `en`, on both the textarea and the
 * card itself. The fix mirrored the card into `sessionStorage` under
 * `DEVICE_DATA_KEY.studioDraft`, registered in `lib/device-data.ts` so "delete my
 * device data" clears it.
 *
 * 2026-12 redesign: the card is the visitor's texture type and there is nothing to type
 * on it. The one choice left is the size, and it lives under the same key as
 * `{"format":"story"|"post"}`. What the older cases protected is asserted on that:
 *  - the choice survives a language switch and is session-scoped (typed copy, before);
 *  - an untouched page stores nothing, and the words on the card follow the language
 *    (the untouched card and the preset, before);
 *  - the card follows the newest scan, not whatever was on screen when the draft was
 *    written (a draft typed over an older scan, before);
 *  - a draft of the older shape, still in a tab that was open over the release, puts none
 *    of its text on the card.
 */

const DRAFT_KEY = "aru_studio_draft_v1";
const STORY = "스토리 9:16";
const POST = "게시물 3:4";
/** The card's own width over its height. */
const RATIO = { [STORY]: 360 / 640, [POST]: 360 / 480 };

// Near the line on shine and reactivity on purpose, so one scan can move the type.
const SURVEY = { type: "중성", concerns: [], category: "세럼", budget: 999999, avoid: [], feel: { bare: 2, noon: 1, react: 1 } };
const scan = (oil: number, redness: number) => ({ oil, redness, pores: 0, confidence: 0.8, retakeRecommended: false });

async function switchLanguage(page: Page, label: string, code: string) {
  await page.click('button[aria-label="Language"]');
  await page.getByRole("option", { name: new RegExp(label) }).click();
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 })
    .toBe(code);
  // The provider holds the doomed tree `inert` while a dictionary chunk is in flight;
  // wait for the hold to lift so the assertions read the remounted tree.
  await expect
    .poll(async () => page.evaluate(() => document.body.hasAttribute("inert")), { timeout: 20_000 })
    .toBe(false);
}

async function startInKorean(page: Page, draft?: string) {
  await page.addInitScript(
    ([survey, stored, key]) => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", survey as string);
      if (stored) sessionStorage.setItem(key as string, stored);
    },
    [JSON.stringify(SURVEY), draft ?? null, DRAFT_KEY] as const,
  );
  await page.goto("/studio");
  await expect.poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe("ko");
}

const size = (page: Page, lang: Lang, format: string) => page.locator("main").getByRole("button", { name: tIn(lang, format), exact: true });

/** The size that is pressed, and the card really drawn in it. */
async function expectSize(page: Page, lang: Lang, format: typeof STORY | typeof POST) {
  await expect(size(page, lang, format), `${lang}: ${format} is not the chosen size`).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('main button[aria-pressed="true"]')).toHaveCount(1);
  const card = (await page.getByTestId("share-card").boundingBox())!;
  expect(card.width / card.height).toBeCloseTo(RATIO[format], 2);
}

/** Every word of the card's type, in one language. */
async function expectCard(page: Page, lang: Lang, key: TextureKey) {
  const card = page.getByTestId("share-card");
  await expect(card.getByRole("heading", { level: 2 })).toHaveText(new RegExp(`^${tIn(lang, TEXTURE_COPY[key].name).split(/\s+/).join("\\s*")}$`));
  await expect(card.getByText(tIn(lang, TEXTURE_COPY[key].line), { exact: true })).toBeVisible();
}

const draftOf = (page: Page) => page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY);

test("a language switch on /studio keeps the size the visitor chose", async ({ page }) => {
  await startInKorean(page);
  await expectSize(page, "ko", STORY);
  await size(page, "ko", POST).click();
  await expectSize(page, "ko", POST);

  await switchLanguage(page, "English", "en");
  await expectSize(page, "en", POST);
  await expectCard(page, "en", "cotton");

  await switchLanguage(page, "日本語", "ja");
  await expectSize(page, "ja", POST);
  await expectCard(page, "ja", "cotton");

  // The draft is session-scoped and holds the choice and nothing else; nothing like it is
  // in localStorage.
  expect(JSON.parse((await draftOf(page))!)).toEqual({ format: "post" });
  expect(await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY)).toBeNull();
});

test("an untouched /studio card translates, and leaves no draft", async ({ page }) => {
  await startInKorean(page);
  await expectCard(page, "ko", "cotton");

  await switchLanguage(page, "English", "en");
  await expectCard(page, "en", "cotton");
  await expectSize(page, "en", STORY);
  expect(await draftOf(page)).toBeNull();
});

test("the card follows a newer scan, and the chosen size stays", async ({ page }) => {
  await startInKorean(page);
  await page.evaluate((value) => sessionStorage.setItem("gyeol_scan", value), JSON.stringify(scan(0, 0)));
  await page.reload();
  await expectCard(page, "ko", "cotton");
  await size(page, "ko", POST).click();

  // Same scan, reloaded: the choice is still there.
  await page.reload();
  await expectSize(page, "ko", POST);

  // A new scan in the same tab: shinier, so another type.
  await page.evaluate((value) => sessionStorage.setItem("gyeol_scan", value), JSON.stringify(scan(2, 0)));
  await page.reload();
  await expectCard(page, "ko", "foam");
  await expect(page.getByTestId("share-card").getByText(TEXTURE_COPY.cotton.line)).toHaveCount(0);
  await expectSize(page, "ko", POST);
});

test("card text kept by the older editor does not reach the card", async ({ page }) => {
  const typed = "내 피부, 오늘은 최고";
  await startInKorean(page, JSON.stringify({ headline: typed, reads: [{ label: "유분", value: "아주 좋음", calm: true }], scan: null }));
  await expectCard(page, "ko", "cotton");
  await expectSize(page, "ko", STORY);
  await expect(page.locator("main")).not.toContainText(typed);
  await expect(page.locator("main")).not.toContainText("아주 좋음");
});
