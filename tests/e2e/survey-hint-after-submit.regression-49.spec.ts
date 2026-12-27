import { expect, test, type Page } from "@playwright/test";
import { answerQuiz, expectQuizStep, quizAction } from "./support/quiz";

/**
 * Two /survey defects found by the cycle 114 bug hunt, both on what a submit leaves
 * behind.
 *
 * 1. A scan concern the visitor unpressed and submitted came back pressed. The draft is
 *    the only place that records which scan hint was already absorbed (`hintFor`), and
 *    submit deleted the whole draft, so a return to /survey (the 설문 step link on
 *    /report, or Back) applied the same hint again: 유분 pressed, and a resubmit that
 *    changed only the budget saved `concerns: ["유분"]`. Submit now keeps `{ hintFor }`
 *    alone, with no answer fields, so nothing stale can be restored from it and
 *    regression-40's "submitting clears the draft" (no scan, so no hint) is unchanged.
 *    `hintFor` is still the concern list, so a rescan flagging the same signals leaves
 *    the choice alone too, as a language-switch remount already did before submit.
 *
 * 2. `survey_completed.hasScan` was `Boolean(scanHint?.concerns.length)`: false for a
 *    calm scan that /report applied, while the same session's reco_viewed recorded
 *    scanApplied=true. It is now whether a scan reading exists, so it is true and
 *    scanApplied false, by design, for a retake-recommended or low-confidence reading.
 *
 * 2026-12 redesign: the concerns are question 4 and the hint is above their chips. The way
 * back is the link under the type on /report; the submit replaces /survey in the history,
 * so Back no longer leads there. The change made on the second pass is a feel answer,
 * because the budget is no longer asked on /survey.
 */

const FUNNEL_KEY = "aru_funnel_events_v1";
// 2 is the highest level /scan writes; oil at 2 flags 유분 and nothing else does here.
const OILY = { oil: 2, redness: 0, pores: 0, confidence: 0.9 };

const options = (page: Page) => page.locator('main [role="group"] button');
const pressed = (page: Page) => page.locator('main [role="group"] button[aria-pressed="true"]');
const chip = (page: Page, name: string) => page.locator("main").getByRole("button", { name, exact: true });
const stored = (page: Page, key: string) =>
  page.evaluate((k) => JSON.parse(sessionStorage.getItem(k) ?? "null") as Record<string, unknown> | null, key);

async function openSurvey(page: Page, session: Record<string, unknown>) {
  await page.addInitScript((values) => {
    // Once per tab, so a later navigation does not reset what the test changed.
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    localStorage.setItem("aru.lang", "ko");
    for (const [key, value] of Object.entries(values)) if (value) sessionStorage.setItem(key, JSON.stringify(value));
  }, session);
  await page.goto("/survey");
  await expect.poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe("ko");
}

/** Through the three feel questions to the concerns. */
async function toConcerns(page: Page, feel: readonly [number, number, number]) {
  for (const [i, choice] of feel.entries()) {
    await expectQuizStep(page, i + 1);
    await options(page).nth(choice).click();
  }
  await expectQuizStep(page, 4);
}

async function submitFromConcerns(page: Page) {
  await quizAction(page).click();
  await expectQuizStep(page, 5);
  await quizAction(page).click();
  await page.waitForURL("**/report");
}

test("a scan concern the visitor unpressed and submitted stays unpressed on the way back", async ({ page }) => {
  await openSurvey(page, { gyeol_scan: OILY });
  await toConcerns(page, [1, 2, 1]);
  await expect(pressed(page)).toHaveText(["유분"]);

  await chip(page, "유분").click();
  await expect(pressed(page)).toHaveCount(0);
  await submitFromConcerns(page);
  expect(await stored(page, "aru_survey_draft_v1"), "only which hint was absorbed, and no answer").toEqual({ hintFor: "유분" });

  await page.locator('main a[href="/survey"]').click();
  await page.waitForURL("**/survey");
  // Change only the second answer and submit again: 유분 must not ride along.
  await toConcerns(page, [1, 3, 1]);
  await expect(page.locator('main a[href="/scan"]'), "the hint itself is still there").toBeVisible();
  await expect(pressed(page)).toHaveCount(0);
  await submitFromConcerns(page);
  const survey = await stored(page, "gyeol_survey");
  expect(survey?.concerns).toEqual([]);
  expect(survey?.feel).toEqual({ bare: 1, noon: 3, react: 1 });
});

test("a hint absorbed before the redesign is not applied again to the answers saved then", async ({ page }) => {
  // What a submit on the old page left behind: a survey without feel answers, and the
  // marker for the scan hint whose 유분 the visitor had turned off.
  await openSurvey(page, {
    gyeol_scan: OILY,
    gyeol_survey: { type: "건성", concerns: ["건조"], budget: 29000, avoid: [], category: "세럼" },
    aru_survey_draft_v1: { hintFor: "유분" },
  });
  await toConcerns(page, [1, 1, 0]);
  await expect(page.locator('main a[href="/scan"]')).toBeVisible();
  await expect(pressed(page)).toHaveText(["건조"]);
});

for (const [label, scan, hasScan, scanApplied] of [
  ["a scan that flags nothing", { oil: 0, redness: 0, pores: 0, confidence: 0.9 }, true, true],
  ["a scan that flags a concern", OILY, true, true],
  ["a scan that asks for a retake", { ...OILY, retakeRecommended: true }, true, false],
  ["no scan", null, false, false],
] as const) {
  test(`survey_completed.hasScan is ${hasScan} after ${label}`, async ({ page }) => {
    await openSurvey(page, { gyeol_scan: scan });
    await answerQuiz(page);
    await quizAction(page).click();
    await page.waitForURL("**/report");
    await expect(page.getByTestId("type-reveal")).toBeVisible();

    const props = (kind: string) =>
      page.evaluate(
        ([key, k]) => {
          const events: { kind: string; props?: Record<string, unknown> }[] = JSON.parse(localStorage.getItem(key) || "[]");
          return events.filter((event) => event.kind === k).map((event) => event.props ?? {});
        },
        [FUNNEL_KEY, kind] as const,
      );
    const completed = await props("survey_completed");
    expect(completed).toHaveLength(1);
    expect(completed[0].hasScan).toBe(hasScan);
    // The same session's report says whether the reading was good enough to use.
    const viewed = await props("reco_viewed");
    expect(viewed).toHaveLength(1);
    expect(viewed[0].scanApplied).toBe(scanApplied);
  });
}
