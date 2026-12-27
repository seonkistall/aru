import { expect, test, type Locator } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { budgetLabel } from "@/lib/recommend";
import { BUDGETS, CATEGORIES } from "@/lib/survey-start";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { openReportTab } from "./support/quiz";

const survey = {
  type: "복합성",
  concerns: ["붉은기"],
  budget: 39000,
  avoid: [],
  category: "크림",
};

// Regression: ISSUE-003 — the report summary rendered the invalid particle "크림를".
// Found by product QA on 2026-07-19.
// Report: .gstack/qa-reports/qa-report-aru-local-2026-07-19.md
//
// 2026-12 redesign: that summary sentence is gone. The product kind and the price are
// filters on the products tab now, and the words the report drops into a Korean sentence
// are the type's name, the kind, the price, the concerns and the skin type. A template has
// one fixed particle and the words do not all end the same way, so this walks every kind
// and price and reads all three tabs for a particle that does not fit the word before it.
const WORDS = [...new Set([
  ...CATEGORIES,
  ...BUDGETS.flatMap((budget) => [budget.label, budgetLabel(budget.won)]),
  ...Object.values(TEXTURE_COPY).map((copy) => copy.name),
  ...["지성", "건성", "복합성", "민감성", "중성"],
  ...["모공", "유분", "건조", "수분부족", "붉은기", "민감", "트러블"],
  "없음",
].map((word) => tIn("ko", word)))];

/** [after a final consonant, after a vowel] */
const PARTICLES = [["을", "를"], ["은", "는"], ["이", "가"], ["과", "와"]] as const;

const endsInConsonant = (word: string) => (word.charCodeAt(word.length - 1) - 0xac00) % 28 > 0;

function wrongParticles(text: string) {
  return WORDS.flatMap((word) =>
    PARTICLES.map(([afterConsonant, afterVowel]) => word + (endsInConsonant(word) ? afterVowel : afterConsonant)),
  ).filter((pair) => new RegExp(`${pair}(?![가-힣])`).test(text));
}

test("no word the report puts into a Korean sentence is followed by the wrong particle", async ({ page }) => {
  await page.addInitScript((value) => {
    localStorage.setItem("aru.lang", "ko");
    sessionStorage.setItem("gyeol_survey", JSON.stringify(value));
  }, survey);
  await page.goto("/report");
  const main = page.locator("main");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  const seen = [await main.innerText()];

  await openReportTab(page, 2);
  seen.push(await main.innerText());

  await openReportTab(page, 1);
  const kinds = page.getByRole("group", { name: tIn("ko", "제품 종류") }).getByRole("button");
  await expect(kinds).toHaveCount(CATEGORIES.length);
  // The kind that broke is the one this visitor arrives with.
  await expect(page.getByRole("button", { name: tIn("ko", "크림"), exact: true })).toHaveAttribute("aria-pressed", "true");
  const press = async (chip: Locator) => {
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    seen.push(await main.innerText());
  };
  for (let i = 0; i < CATEGORIES.length; i += 1) await press(kinds.nth(i));
  const prices = page.getByRole("group", { name: tIn("ko", "가격대") }).getByRole("button");
  await expect(prices).toHaveCount(BUDGETS.length);
  for (let i = 0; i < BUDGETS.length; i += 1) await press(prices.nth(i));

  expect(wrongParticles("크림를 보고 골랐어요"), "the check knows the sentence that shipped").toEqual(["크림를"]);
  expect(wrongParticles(seen.join("\n"))).toEqual([]);
});
