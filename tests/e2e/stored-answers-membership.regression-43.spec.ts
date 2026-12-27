import { expect, test, type Page } from "@playwright/test";
import { recommend, type Survey } from "@/lib/recommend";
import { BUDGETS, CATEGORIES } from "@/lib/survey-start";
import { answerQuiz, expectQuizStep, openReportTab, quizAction } from "./support/quiz";

/**
 * Regression: `/survey` and `/checkin` restored a stored answer that is not one of the
 * values they offer.
 *
 * Both screens copied fields out of `sessionStorage` on a truthiness or `typeof` check
 * alone — `if (saved.type) setType(saved.type)` and friends. A string an older build
 * wrote, a renamed category, or an edited tab therefore became state, and the failure is
 * invisible rather than loud: nothing in the rendered chip list equals the value, so no
 * chip reads as pressed, while `/survey`'s `ready` test counts the field as answered and
 * enables submit. The submit then writes the value through to `/report`.
 *
 * Measured first on a production build at 360x800 against `next start`, `gyeol_survey`
 * seeded per case, before the fix:
 *
 *   - `{ type: "초지성", category: "앰플" }` — 2 chips pressed (유분, 2만원), neither
 *     피부 타입 nor 제품 종류 showing anything, submit ENABLED. Submitting stored the
 *     pair verbatim and `/report`'s picks step read `앰플 · 0개` with 0 `/api/out`
 *     links and the empty-picks section rendered.
 *   - `{ budget: 1234 }` — 3 pressed, no 예산 chip, submit ENABLED, and `/report`
 *     scored `세럼 · 3개` with 4 `/api/out` links against a band no chip offers.
 *   - `{ concerns: ["우주고민", "유분"] }` — 4 pressed, and the non-member rode through
 *     the submit into `gyeol_survey` and on to `/report`.
 *
 * After the fix the first two leave submit DISABLED, the third keeps only `유분`, and the
 * valid control is byte-identical: 4 pressed, submit enabled, `세럼 · 3개`, 4 `/api/out`
 * links.
 *
 * `isSurvey` (`lib/recommend.ts`) is untouched and is not the fix: it is a structural
 * guard on purpose, because `/report` must keep rendering a survey whose category the
 * catalogue no longer stocks instead of throwing. The screen that offers the options is
 * the one that can say which values are offerable, so each restore passes its own option
 * list to `storedOption` / `storedOptions` (`lib/stored-option.ts`). What is SAVED, and
 * when, is unchanged.
 *
 * 2026-12 redesign: /survey asks three feel questions, concerns and what to avoid. The
 * skin type is worked out from the feel answers, and category and budget are chips on
 * /report's products step. So the same rule now covers: an answer index a question does
 * not have (the last button then goes back to that question instead of submitting), a
 * concern or an ingredient no chip offers, and a stored category or budget no chip
 * offers, which a new submit replaces and the products step lets the visitor replace.
 * Surveys saved before the redesign have no `feel` and are still on people's phones.
 */

const DRAFT_KEY = "aru_survey_draft_v1";
const SURVEY_KEY = "gyeol_survey";
const FUNNEL_KEY = "aru_funnel_events_v1";
const CHECKIN_DRAFT_KEY = "aru_checkin_draft_v1";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const USE_ID = "membership-use";

// A submitted survey in today's shape. 크림 and 29000 are not what the quiz starts with
// for these answers (세럼, 999999), so keeping them and resetting them look different.
const VALID: Survey = { type: "복합성", concerns: ["유분"], budget: 29000, avoid: ["향료"], category: "크림", feel: { bare: 1, noon: 3, react: 1 } };
// What the old survey page stored: the type was a chip, and there were no feel answers.
const OLD = { type: "지성", concerns: ["유분"], budget: 29000, avoid: [], category: "크림" };

const options = (page: Page) => page.locator('main [role="group"] button');
const pressed = (page: Page) => page.locator('main [role="group"] button[aria-pressed="true"]');
/** Without the times a submit, a draft and a pressed chip are dated with. */
const stored = (page: Page, key: string) =>
  page.evaluate((k) => {
    const value = JSON.parse(sessionStorage.getItem(k) ?? "null") as Record<string, unknown> | null;
    delete value?.at;
    delete value?.edited;
    return value;
  }, key);
/** The products step's two rows of chips, by the value each stores. */
const kindChip = (page: Page, category: Survey["category"]) => page.locator('main [role="group"]').nth(0).getByRole("button").nth(CATEGORIES.indexOf(category));
const budgetChip = (page: Page, won: number) => page.locator('main [role="group"]').nth(1).getByRole("button").nth(BUDGETS.findIndex((b) => b.won === won));
const completions = (page: Page) =>
  page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? "[]") as { kind: string }[]).filter((e) => e.kind === "survey_completed").length, FUNNEL_KEY);

async function open(page: Page, path: "/survey" | "/report", seed: { survey?: unknown; draft?: unknown }) {
  await page.addInitScript((value) => {
    // Once per tab, so a later navigation does not put back what the test changed.
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    localStorage.setItem("aru.lang", "ko");
    if (value.survey !== undefined) sessionStorage.setItem("gyeol_survey", JSON.stringify(value.survey));
    if (value.draft !== undefined) sessionStorage.setItem("aru_survey_draft_v1", JSON.stringify(value.draft));
  }, seed);
  await page.goto(path);
  await expect.poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe("ko");
}

/** Which options are pressed on the question that is open, by position. */
const pressedPositions = (page: Page) =>
  options(page).evaluateAll((els) => els.flatMap((el, i) => (el.getAttribute("aria-pressed") === "true" ? [i] : [])));

for (const [name, feel, question] of [
  // 3 is an answer to the first two questions and not to the third, which has three.
  ["one past the end of the third question", { bare: 3, noon: 0, react: 3 }, 3],
  ["a string", { bare: 1, noon: "3", react: 1 }, 2],
  ["negative", { bare: -1, noon: 3, react: 1 }, 1],
  ["a fraction", { bare: 1.5, noon: 3, react: 1 }, 1],
] as const) {
  test(`a stored feel answer that is ${name} is not restored, and the last button asks for it`, async ({ page }) => {
    // On the last question, as after a language switch there: this is the one place the
    // quiz can be finished without going through the question again.
    const survey = { ...VALID, feel };
    await open(page, "/survey", { survey, draft: { step: 4 } });
    await expectQuizStep(page, 5);
    await quizAction(page).click();

    await expectQuizStep(page, question);
    await expect(options(page).first()).toBeVisible();
    await expect(pressed(page), "no option equals the stored value, so none may read as chosen").toHaveCount(0);
    expect(await stored(page, SURVEY_KEY), "nothing was submitted").toEqual(survey);
    expect(await completions(page)).toBe(0);
    const id = (["bare", "noon", "react"] as const)[question - 1];
    expect((await stored(page, DRAFT_KEY))?.[id], "the draft holds no value for it").toBeNull();
  });
}

test("a concern and an ingredient that are not chips are dropped, and the rest of the answer is kept", async ({ page }) => {
  await open(page, "/survey", { survey: { ...VALID, concerns: ["우주고민", "유분"], avoid: ["진주가루", "향료"] } });

  await answerQuiz(page, { bare: 1, noon: 3, react: 1 });
  await expect(pressed(page)).toHaveText(["향료"]);
  const draft = await stored(page, DRAFT_KEY);
  expect(draft?.concerns).toEqual(["유분"]);
  expect(draft?.avoid).toEqual(["향료"]);

  await quizAction(page).click();
  await page.waitForURL("**/report");
  const submitted = await stored(page, SURVEY_KEY);
  expect(submitted?.concerns, "the non-member must not reach /report").toEqual(["유분"]);
  expect(submitted?.avoid).toEqual(["향료"]);
});

test("a survey saved before the feel questions, with values no chip offers, does not carry them into a new one", async ({ page }) => {
  await open(page, "/survey", { survey: { ...OLD, type: "초지성", category: "앰플", budget: 1234 } });

  // The old answers say nothing about the three questions, so none reads as answered.
  await expectQuizStep(page, 1);
  await expect(options(page)).toHaveCount(4);
  await expect(pressed(page)).toHaveCount(0);

  await answerQuiz(page, { bare: 1, noon: 3, react: 1 });
  await quizAction(page).click();
  await page.waitForURL("**/report");
  // The type comes from the answers, and the kind and the budget from the quiz's own
  // starting values instead of the two nobody can pick.
  expect(await stored(page, SURVEY_KEY)).toEqual({ ...VALID, category: "세럼", budget: 999999, avoid: [], hintFor: "" });

  await openReportTab(page, 1);
  await expect(kindChip(page, "세럼")).toHaveAttribute("aria-pressed", "true");
  await expect(budgetChip(page, 999999)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("product-card")).toHaveCount(3);
});

test("an old survey with values that are still offered keeps its kind and its budget", async ({ page }) => {
  await open(page, "/survey", { survey: OLD });
  await answerQuiz(page, { bare: 3, noon: 2, react: 0 });
  await quizAction(page).click();
  await page.waitForURL("**/report");
  expect(await stored(page, SURVEY_KEY)).toEqual({ ...OLD, feel: { bare: 3, noon: 2, react: 0 }, hintFor: "" });
});

test("a valid stored survey still restores exactly, through to /report's chips", async ({ page }) => {
  await open(page, "/survey", { survey: VALID });

  for (const [i, answer] of [1, 3, 1].entries()) {
    await expectQuizStep(page, i + 1);
    expect(await pressedPositions(page), `question ${i + 1}`).toEqual([answer]);
    await options(page).nth(answer).click();
  }
  await expectQuizStep(page, 4);
  await expect(pressed(page)).toHaveText(["유분"]);
  await quizAction(page).click();
  await expectQuizStep(page, 5);
  await expect(pressed(page)).toHaveText(["향료"]);
  await quizAction(page).click();
  await page.waitForURL("**/report");
  expect(await stored(page, SURVEY_KEY)).toEqual({ ...VALID, hintFor: "" });

  await openReportTab(page, 1);
  await expect(kindChip(page, "크림")).toHaveAttribute("aria-pressed", "true");
  await expect(budgetChip(page, 29000)).toHaveAttribute("aria-pressed", "true");
  await expect(pressed(page)).toHaveCount(2);
  // And the products are the ones for this kind, budget and avoid list.
  const skus = recommend(VALID).picks.map((pick) => pick.sku.id);
  expect(skus.length).toBeGreaterThan(0);
  const links = page.locator('main a[href^="/api/out"]');
  await expect(links).toHaveCount(skus.length);
  expect(await links.evaluateAll((els) => els.map((el) => new URL((el as HTMLAnchorElement).href).searchParams.get("sku")))).toEqual(skus);
});

test("the /survey draft restore gets the same rule as the submitted survey", async ({ page }) => {
  // The draft is applied after the submitted survey, so a bad draft field over a good
  // submitted one is the case that matters. The type, category and budget are what a
  // draft written before the redesign also held; `step` is one past the last question.
  await open(page, "/survey", {
    survey: VALID,
    draft: { type: "초지성", concerns: ["유분", "우주고민"], category: "앰플", budget: 7, avoid: ["진주가루"], hintFor: null, bare: 9, noon: null, react: 3, step: 5 },
  });

  // Every bad field falls back to the submitted answer, and the quiz opens on question 1.
  await expectQuizStep(page, 1);
  expect(await pressedPositions(page)).toEqual([1]);
  const draft = await stored(page, DRAFT_KEY);
  expect(draft).toEqual({ bare: 1, noon: 3, react: 1, concerns: ["유분"], avoid: [], hintFor: null, step: 0 });

  await answerQuiz(page, { bare: 1, noon: 3, react: 1 });
  await quizAction(page).click();
  await page.waitForURL("**/report");
  // An ingredient no chip offers is filtered out and not carried; the empty list that is
  // left is the draft's answer.
  expect(await stored(page, SURVEY_KEY)).toEqual({ ...VALID, avoid: [], hintFor: "" });
});

test("on /report's products step, a stored kind no chip offers can be replaced by pressing one, and such a budget reads as no limit", async ({ page }) => {
  await open(page, "/report", { survey: { ...OLD, category: "앰플", budget: 1234 } });
  await openReportTab(page, 1);

  // No chip claims a value the visitor cannot see, and the page says there is nothing to
  // show instead of failing on it.
  await expect(page.getByTestId("report-picks-empty")).toBeVisible();
  await expect(options(page)).toHaveCount(CATEGORIES.length + BUDGETS.length);
  await expect(pressed(page)).toHaveCount(1);
  await expect(budgetChip(page, 999999)).toHaveAttribute("aria-pressed", "true");

  await kindChip(page, "세럼").click();
  await expect(page.getByTestId("report-picks-empty")).toHaveCount(0);
  await expect(page.getByTestId("product-card")).toHaveCount(3);
  await budgetChip(page, 29000).click();
  await expect(kindChip(page, "세럼")).toHaveAttribute("aria-pressed", "true");
  await expect(budgetChip(page, 29000)).toHaveAttribute("aria-pressed", "true");
  await expect(pressed(page)).toHaveCount(2);
  const within = recommend({ ...OLD, category: "세럼" } as Survey).picks.length;
  expect(within).toBeGreaterThan(0);
  await expect(page.getByTestId("product-card")).toHaveCount(within);
  expect(await stored(page, SURVEY_KEY)).toEqual({ ...OLD, category: "세럼" });
});

// The card's three questions, in order: 만족도 (3 answers), 트러블 (2), 재구매 (2).
const answers = (page: Page, question: number) => page.locator("main").getByRole("group").nth(question).getByRole("button");
const saveButton = (page: Page) => page.locator("main button.btn-ink");

async function openCheckin(page: Page, draft: unknown) {
  await page.addInitScript(
    ({ startedAt, useId, draftKey, value }) => {
      localStorage.setItem("aru.lang", "ko");
      localStorage.setItem(
        "gyeol_purchases",
        JSON.stringify([{ id: useId, sku_id: "cr3", name: "레드 블레미쉬 수분 크림", confirmedUse: true, ts: startedAt }]),
      );
      sessionStorage.setItem(draftKey, JSON.stringify({ [useId]: value }));
    },
    { startedAt: Date.now() - 3.5 * WEEK_MS, useId: USE_ID, draftKey: CHECKIN_DRAFT_KEY, value: draft },
  );
  await page.goto("/checkin");
  await expect.poll(async () => page.evaluate(() => document.documentElement.lang), { timeout: 20_000 }).toBe("ko");
  // The card's eight controls: 만족도 (3), 트러블 (2), 재구매 (2) and the save button.
  // Asserted so a card that stopped rendering cannot pass one of these cases by emptiness.
  await expect(answers(page, 0)).toHaveCount(3);
  await expect(page.locator("main button")).toHaveCount(8);
}

test("a /checkin satisfaction off the scale is not restored, and saving stays disabled", async ({ page }) => {
  // 7 is not one of the three values `Seg` renders, so no 만족도 pill can show it. With the
  // other two answers valid this is the whole of the defect on this screen: before the
  // guard `ready` counted 7 as an answer, so the save button was ENABLED with that question
  // reading as unanswered, and pressing it wrote satisfaction 7 into the check-in record.
  await openCheckin(page, { sat: 7, trouble: false, repurchase: true });

  await expect(answers(page, 1).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(answers(page, 2).nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(pressed(page)).toHaveCount(2);
  await expect(saveButton(page)).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem("gyeol_checkins"))).toBeNull();
});

test("a /checkin trouble answer that is not a boolean is not restored either", async ({ page }) => {
  await openCheckin(page, { sat: 2, trouble: "yes", repurchase: true });

  await expect(answers(page, 0).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(answers(page, 2).nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(pressed(page)).toHaveCount(2);
  await expect(saveButton(page)).toBeDisabled();
});

test("a valid /checkin draft still restores all three answers", async ({ page }) => {
  await openCheckin(page, { sat: 2, trouble: false, repurchase: true });
  await expect(pressed(page)).toHaveCount(3);
  await expect(answers(page, 0).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(answers(page, 1).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(answers(page, 2).nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(saveButton(page)).toBeEnabled();
});
