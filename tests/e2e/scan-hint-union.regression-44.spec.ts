import { expect, test, type Page } from "@playwright/test";
import { expectQuizStep, quizAction } from "./support/quiz";

/**
 * Regression: the scan hint on `/survey` said it had selected concerns it had not.
 *
 * `loadScanHint` builds "사진에서 확인한 {signals} 항목을 먼저 선택했어요. 내 느낌과 다르면
 * 바꿔주세요." whenever the reading flags anything, and the sentence is unconditional. The
 * pre-selection was not: `setConcerns((prev) => (prev.length ? prev : hint.concerns))`
 * applied only to an EMPTY list. So a visitor with a submitted survey — the one the
 * `/report` scan nudge sends to `/scan` and back — read the sentence over their own chips
 * and none of the photo's.
 *
 * Measured on a production build at 360x800 with `gyeol_survey` =
 * `{"type":"건성","concerns":["건조"],"budget":29000,"avoid":[],"category":"세럼"}` and
 * `gyeol_scan` = `{"oil":3,"redness":0,"pores":0,"confidence":0.9}`, which passes
 * `shouldApplyScan` and flags 유분 alone. Before: the sentence named **1** signal (유분),
 * **4** chips pressed (세럼, 건성, 건조, 2만원), and **1** named signal was not pressed.
 * With `{"oil":3,"redness":2,"pores":2}`: **3** named, the same **4** pressed, **3** named
 * and not pressed. After: **0** named and not pressed in both, and the visitor's 건조 is
 * still pressed — the hint ADDS to the list rather than replacing it or skipping it.
 *
 * The union keeps the visitor's own answers first and in their order (the draft reads
 * `["건조","유분"]`, not `["유분","건조"]`), and it is the same set `/report` already scores
 * on: `effectiveConcerns` in `lib/recommend.ts` unions the identical three signals into
 * `survey.concerns`. Neither the chips nor `lib/recommend.ts` caps how many concerns may be
 * selected, so the union has no cap to run into.
 *
 * What is NOT changed: the hint is still absorbed once per hint, keyed on the draft's
 * `hintFor`, which is cycle 64's rule and what lets a deliberately cleared list stay
 * cleared — `survey-draft-lang-switch.regression-40` pins that side and is unedited. No
 * copy changed.
 *
 * 2026-12 redesign: the sentence and the chips are question 4 of the quiz, and the type,
 * category and budget chips are gone from it. The rule is the same, over a survey saved
 * with today's feel answers and over one saved before they existed.
 */

const DRAFT_KEY = "aru_survey_draft_v1";
// Submitted surveys whose single concern is disjoint from anything the readings below
// flag, so every pressed hint chip can only have come from the hint.
const BEFORE_REDESIGN = { type: "건성", concerns: ["건조"], budget: 29000, avoid: [], category: "세럼" };
const SUBMITTED = { ...BEFORE_REDESIGN, feel: { bare: 1, noon: 1, react: 0 } };

const options = (page: Page) => page.locator('main [role="group"] button');
const chip = (page: Page, name: string) => page.locator("main").getByRole("button", { name, exact: true });
const draftOf = (page: Page) =>
  page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? "null") as { concerns: string[]; hintFor: string | null }, DRAFT_KEY);

/** To the concerns, answering the feel questions as SUBMITTED does. */
async function openConcerns(page: Page) {
  await page.goto("/survey");
  await expect.poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe("ko");
  for (const [i, choice] of [1, 1, 0].entries()) {
    await expectQuizStep(page, i + 1);
    await options(page).nth(choice).click();
  }
  await expectQuizStep(page, 4);
  // The hint block is on screen, which is what makes the sentence a promise.
  await expect(page.locator('main a[href="/scan"]')).toBeVisible();
}

async function seed(page: Page, survey: unknown, scan: Record<string, number>) {
  await page.addInitScript(
    ([answers, reading]) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", JSON.stringify(answers));
      sessionStorage.setItem("gyeol_scan", JSON.stringify(reading));
    },
    [survey, scan] as const,
  );
}

/** The signals the sentence itself names, read off the rendered text rather than assumed:
 *  every chip label that occurs in it, in the order it occurs. */
async function namedSignals(page: Page): Promise<string[]> {
  const sentence = await page.locator('main p:has(+ a[href="/scan"])').innerText();
  const labels = (await options(page).allInnerTexts()).map((label) => label.trim());
  expect(labels, "question 4 offers its twelve concerns").toHaveLength(12);
  return labels.filter((label) => sentence.includes(label)).sort((a, b) => sentence.indexOf(a) - sentence.indexOf(b));
}

const pressedLabels = (page: Page) =>
  page.locator('main [role="group"] button[aria-pressed="true"]').evaluateAll((els) => els.map((el) => el.textContent!.trim()));

for (const [label, survey, scan, count] of [
  ["one signal, over a submitted survey,", SUBMITTED, { oil: 2, redness: 0, pores: 0, confidence: 0.9 }, 1],
  ["three signals, over a submitted survey,", SUBMITTED, { oil: 2, redness: 2, pores: 2, confidence: 0.9 }, 3],
  ["three signals, over a survey from before the redesign,", BEFORE_REDESIGN, { oil: 2, redness: 1, pores: 1, confidence: 0.9 }, 3],
] as const) {
  test(`the scan hint's ${label} show as pressed, and the visitor's own concern stays`, async ({ page }) => {
    await seed(page, survey, scan);
    await openConcerns(page);

    const signals = await namedSignals(page);
    expect(signals, `the reading flags ${count}`).toHaveLength(count);

    // Every signal the sentence names is pressed. This is the assertion the bug failed:
    // the sentence claimed a selection the screen did not show.
    const pressed = await pressedLabels(page);
    expect(
      signals.filter((signal) => !pressed.includes(signal)),
      `the sentence names ${signals.join("·")} as selected, so each must be pressed`,
    ).toEqual([]);

    // And the visitor's own answer was added to, not replaced, with nothing else pressed.
    expect(pressed, "the submitted concern must still be pressed").toContain("건조");
    expect(pressed).toHaveLength(count + 1);
    await expect(quizAction(page)).toBeEnabled();

    // The draft records the union with the visitor's own concern FIRST, in their order,
    // and which hint it absorbed.
    const draft = await draftOf(page);
    expect(draft.concerns).toEqual(["건조", ...signals]);
    expect(draft.hintFor, "the draft records which hint it absorbed").toBe(signals.join(","));
  });
}

test("a concern the visitor already chose and the photo also flags is not listed twice", async ({ page }) => {
  await seed(page, { ...SUBMITTED, concerns: ["붉은기", "건조"] }, { oil: 2, redness: 2, pores: 0, confidence: 0.9 });
  await openConcerns(page);
  expect(await namedSignals(page)).toEqual(["유분", "붉은기"]);
  expect((await draftOf(page)).concerns).toEqual(["붉은기", "건조", "유분"]);
});

test("an absorbed hint is not re-applied on the next mount, so removing one of its concerns sticks", async ({ page }) => {
  // The union must stay once-per-hint. If it ran on every mount it would undo the tap
  // that removes a concern the photo suggested, which is exactly what the sentence
  // invites ("내 느낌과 다르면 바꿔주세요").
  await seed(page, SUBMITTED, { oil: 2, redness: 2, pores: 2, confidence: 0.9 });
  await openConcerns(page);
  const signals = await namedSignals(page);
  expect(signals).toHaveLength(3);
  expect(await pressedLabels(page)).toEqual(expect.arrayContaining(signals.slice()));

  // The visitor disagrees with one of them and taps it off.
  const dropped = signals[0];
  await chip(page, dropped).click();
  await expect(chip(page, dropped)).toHaveAttribute("aria-pressed", "false");
  expect((await draftOf(page)).concerns, "the draft records the removal").not.toContain(dropped);

  // Same hint, same session, a fresh mount, which opens on the question that was left: the
  // draft has already absorbed the hint.
  await page.reload();
  await expectQuizStep(page, 4);
  await expect(page.locator('main a[href="/scan"]')).toBeVisible();
  expect(await namedSignals(page), "the sentence is unchanged").toEqual(signals);
  const pressed = await pressedLabels(page);
  expect(pressed, "the removal survives the remount").not.toContain(dropped);
  expect(pressed, "the other two are still pressed").toEqual(expect.arrayContaining(signals.slice(1)));
  expect(pressed, "and so is the visitor's own concern").toContain("건조");
});
