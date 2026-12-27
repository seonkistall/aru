import { expect, type Page } from "@playwright/test";

/**
 * Drives the quiz and the report the way a visitor does, by position and role, so the
 * same steps work in all five languages. A spec that is about one of these screens
 * should press its own buttons; this is for the ones that only need to get past them.
 */

export type QuizAnswers = {
  /** Answer positions, 0-based, as listed on the screen (lib/texture-type.ts). */
  bare?: number;
  noon?: number;
  react?: number;
  /** Chip positions, 0-based. */
  concerns?: number[];
  avoid?: number[];
};

/** The quiz ignores a press for 350 ms after a question changes, so that a double tap
 *  cannot answer the next one. A driver is faster than that and has to wait it out. */
const SETTLE_MS = 420;

export async function expectQuizStep(page: Page, step: number) {
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(step));
  await page.waitForTimeout(SETTLE_MS);
}

const options = (page: Page) => page.locator("main").getByRole("group").getByRole("button");

/** From /survey, question 1, to the last question, with everything answered. */
export async function answerQuiz(page: Page, { bare = 1, noon = 2, react = 1, concerns = [], avoid = [] }: QuizAnswers = {}) {
  for (const [i, choice] of [bare, noon, react].entries()) {
    await expectQuizStep(page, i + 1);
    await options(page).nth(choice).click();
  }
  await expectQuizStep(page, 4);
  for (const chip of concerns) await options(page).nth(chip).click();
  await quizAction(page).click();
  await expectQuizStep(page, 5);
  for (const chip of avoid) await options(page).nth(chip).click();
}

/** The one filled button under the question: "next" on question 4, "see my texture" on 5. */
export function quizAction(page: Page) {
  return page.locator("main button.btn-ink");
}

/** /survey to /report. */
export async function finishQuiz(page: Page, answers?: QuizAnswers) {
  await answerQuiz(page, answers);
  await quizAction(page).click();
  await page.waitForURL("**/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
}

/** The report's three tabs: 0 my texture, 1 products, 2 routine. */
export async function openReportTab(page: Page, index: 0 | 1 | 2) {
  const tab = page.getByRole("tab").nth(index);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}
