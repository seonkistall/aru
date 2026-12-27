import { expect, test, type Browser, type Page } from "@playwright/test";
import { recommend, type Survey } from "@/lib/recommend";
import { expectQuizStep, openReportTab } from "./support/quiz";

/**
 * A returning visitor's saved `scan`, in a shape no capture ever wrote.
 *
 * `/report` in a fresh tab falls back to `loadLastResult()` and hands the record
 * straight to `recommend(saved.survey, saved.scan ?? null)` (`loadInitialView`,
 * `app/report/page.tsx`). `shouldApplyScan` (`lib/recommend.ts`) is
 * `Boolean(scan && !scan.retakeRecommended && (scan.confidence ?? 0.7) >= 0.58)` — a
 * truthiness test plus two optional fields — so a truthy non-reading set `scanApplied`
 * and every pick reason opened "카메라에서 확인한 피부 특징과 ...", with the analysis
 * card's own line and the trust chip title saying the same, on a record with no camera
 * data in it. Nothing threw, so nothing on screen contradicted it.
 *
 * Measured on a production build before the guard, with `reads: null` and the survey
 * below: `scan: null` gave 0 occurrences of "카메라에서 확인한" on the picks step;
 * `1`, `"x"`, `[]`, `{}` and `true` each gave 3, on the same three SKUs
 * (sr1/sr2/sr3) that `scan: null` picks — the survey-only picks under camera copy.
 *
 * The unit half, including which wrong shapes reach `scanApplied` at all, is
 * `tests/scan-shape.test.ts`.
 *
 * 2026-12 redesign: the claims are now a line under the three gauges on the type step, the
 * camera section's own text, the pick reasons that name what the photo showed, the
 * "추천 기준" sentence on the products step, and the reasons on the routine step. The rule
 * the wrong shapes are held to is one sentence: every step reads word for word as it does
 * for a record whose scan is null. The record is one saved before the feel questions.
 */

const SURVEY: Survey = { type: "복합성", concerns: ["모공", "붉은기"], budget: 29000, avoid: ["향료"], category: "세럼" };

// The six fields `app/scan/use-capture-analysis.ts` writes, which is the only shape a
// capture has ever stored. Oil at 2 is a signal SURVEY does not name, so the reasons that
// use it can only have come from the scan.
const GOOD_SCAN = { oil: 2, redness: 1, pores: 1, confidence: 0.82, retakeRecommended: false, source: "roi" };

// The strings `reads` has to satisfy `isSkinReads` with, so the camera section renders
// and its trust line is there to be checked. Same record as regression-31.
const READS = {
  oil: { value: "유분 많음", level: 2, calm: false, confidence: 0.82 },
  pores: { value: "결 약간 보임", level: 1, calm: false, confidence: 0.82 },
  redness: { value: "붉은기 약간", level: 1, calm: false, confidence: 0.82 },
  overall: { value: "균형 관리 필요", level: 2, calm: false, confidence: 0.82 },
  headline: "T존 유분과 피부결을 함께 볼게요",
  narrative: "T존 유분감이 비교적 뚜렷하고, 볼에 옅은 붉은기가 보여요. 피부결은 약간 보이는 편이에요.",
  confidence: 0.82,
  confidenceLabel: "보통",
  retakeRecommended: false,
  retakeReasons: [],
  signals: [
    { label: "조명", ok: true, detail: "분석하기 좋은 밝기예요" },
    { label: "반사", ok: true, detail: "반사가 크지 않아요" },
    { label: "노출 여유", ok: true, detail: "볼 색에 여유가 남아 있어요" },
    { label: "피부 영역", ok: true, detail: "볼/T존 영역이 충분히 잡혔어요" },
  ],
  source: "roi-calibrated",
  extras: [],
};

// How every sentence that claims the photo was used begins, as opposed to the ones that
// offer to use the camera ("카메라로 ..."). The control below finds it in every part of a
// report that did use one, so a wording change cannot turn these checks into nothing.
const CAMERA_CLAIM = "카메라에서";
const ERROR_BOUNDARY = "앗, 잠깐 멈췄어요";
// What the picks say with and without the reading, in the language every test here uses.
const REASONS = recommend(SURVEY, null).picks.map((pick) => pick.reason);
const REASONS_WITH_SCAN = recommend(SURVEY, GOOD_SCAN).picks.map((pick) => pick.reason);

async function openPage(browser: Browser, path: "/report" | "/care", stores: { local?: Record<string, unknown>; session?: Record<string, unknown> }) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(({ local = {}, session = {} }) => {
    localStorage.setItem("aru.lang", "ko");
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    for (const [key, value] of Object.entries(local)) localStorage.setItem(key, JSON.stringify(value));
    for (const [key, value] of Object.entries(session)) sessionStorage.setItem(key, JSON.stringify(value));
  }, stores);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  return { context, page, pageErrors };
}

/** localStorage only: the empty session is what sends /report and /care down the
 *  saved-result fallback. */
const savedRecord = (scan: unknown, reads: unknown) => ({ local: { aru_last_result: { survey: SURVEY, scan, reads, ts: Date.now() } } });

/** What a visitor can read on the three steps, in the parts that make a claim of their own:
 *  the type and its gauges, the camera section, the product cards, the rest of the products
 *  step, the routine. innerText, not textContent, so a claim hidden by CSS does not count
 *  as present; every <details> is opened first, because its text is one tap away. */
async function readParts(page: Page) {
  const read = async (index: 0 | 1 | 2, inner: string) => {
    await openReportTab(page, index);
    await expect(page.locator("main h1")).toBeVisible();
    return page.locator("main").evaluate((main, selector) => {
      for (const details of main.querySelectorAll("details")) details.open = true;
      const parts = [...main.querySelectorAll<HTMLElement>(selector)].map((el) => el.innerText);
      return { inner: parts.join("\n"), rest: parts.reduce((text, part) => text.replace(part, ""), (main as HTMLElement).innerText) };
    }, inner);
  };
  const type = await read(0, '[data-testid="camera-reading"]');
  const products = await read(1, '[data-testid="product-card"]');
  const routine = await read(2, "nothing");
  return { type: type.rest, camera: type.inner, cards: products.inner, basis: products.rest, routine: routine.rest };
}

/** Those parts for one saved record, with the checks every report has to pass. */
async function reportFor(browser: Browser, scan: unknown, reads: unknown) {
  const { context, page, pageErrors } = await openPage(browser, "/report", savedRecord(scan, reads));
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  const parts = await readParts(page);
  // Still a report with its shop links, not a degraded page.
  await openReportTab(page, 1);
  await expect(page.locator('main a[href^="/api/out"]')).toHaveCount(REASONS.length);
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  await context.close();
  return parts;
}

function expectNoClaim(parts: Awaited<ReturnType<typeof readParts>>) {
  for (const [part, text] of Object.entries(parts)) expect(text, `${part} claims a camera reading`).not.toContain(CAMERA_CLAIM);
}

const WRONG: [string, unknown][] = [
  ["the number 1", 1],
  ['the string "x"', "x"],
  ["an empty array", []],
  ["an empty object", {}],
  ["true", true],
  // These two would say more than that a photo exists: one names what it showed, the
  // other that it was not good enough.
  ["an object with only an oil level", { oil: 2 }],
  ["an object with only a low confidence", { confidence: 0.2 }],
];

// `reads: null` is the record the measurement used and the honest one to test: a store
// carrying a scan no capture wrote has no reading behind it either.
for (const [name, scan] of WRONG) {
  test(`a saved scan that is ${name} leaves /report as it is without a scan`, async ({ browser }) => {
    const without = await reportFor(browser, null, null);
    expectNoClaim(without);
    expect(await reportFor(browser, scan, null)).toEqual(without);
  });
}

test("with a real reading beside it, the wrong-shaped scan still does not count as used", async ({ browser }) => {
  // The one case where `reads` is genuine and only `scan` is wrong. The camera section is
  // there, because there is a reading to show, and it does not say the reading was used.
  const without = await reportFor(browser, null, READS);
  expect(without.camera).toContain(READS.narrative);
  expectNoClaim(without);
  expect(await reportFor(browser, {}, READS)).toEqual(without);
  expect(await reportFor(browser, { oil: 2 }, READS)).toEqual(without);
});

test("a saved scan in the shape a capture writes still says the camera was used", async ({ browser }) => {
  // The failure path of the guard: too strict and a returning visitor silently loses
  // their capture, which is the same lie in the other direction.
  const parts = await reportFor(browser, GOOD_SCAN, READS);
  for (const [part, text] of Object.entries(parts)) expect(text, `${part} dropped the camera reading`).toContain(CAMERA_CLAIM);
  expect(REASONS_WITH_SCAN, "the reading changes at least one reason").not.toEqual(REASONS);
  for (const reason of REASONS_WITH_SCAN) expect(parts.cards).toContain(reason);
});

test("/care takes the same record without claiming the camera", async ({ browser }) => {
  // /care reads `scan` out of the same two stores with the same two lines, so it had the
  // same hole; its reasons come from the same recommend() call.
  const read = async (scan: unknown) => {
    const { context, page, pageErrors } = await openPage(browser, "/care", savedRecord(scan, READS));
    // Still the live /care screen, not an empty one.
    await expect(page.getByTestId("care-product")).toHaveCount(REASONS.length);
    await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
    const text = await page.locator("main").innerText();
    expect(pageErrors).toEqual([]);
    await context.close();
    return text;
  };
  const without = await read(null);
  expect(without).not.toContain(CAMERA_CLAIM);
  expect(await read({})).toBe(without);
  expect(await read({ oil: 2 })).toBe(without);
  // And the control: a real reading does reach this page's reasons.
  expect(await read(GOOD_SCAN)).toContain(CAMERA_CLAIM);
});

test("the sessionStorage path is guarded too, not just the saved record", async ({ browser }) => {
  // The fresh-tab fallback is one of two readers. In a tab that HAS a survey in
  // sessionStorage, /report reads `gyeol_scan` from sessionStorage instead, and that
  // read had the identical hole — and it is the one that then mirrors the record into
  // localStorage via saveLastResult(), so an unguarded value here would also be the
  // value every future visit falls back to.
  const without = await reportFor(browser, null, READS);
  const { context, page, pageErrors } = await openPage(browser, "/report", {
    session: { gyeol_survey: SURVEY, gyeol_scan: [], gyeol_reads: READS },
  });
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  expect(await readParts(page)).toEqual(without);

  // And what it mirrored into localStorage for the next visit carries no scan.
  const mirrored = await page.evaluate(() => localStorage.getItem("aru_last_result"));
  expect(mirrored).not.toBeNull();
  expect(JSON.parse(mirrored as string).scan).toBeNull();
  expect(JSON.parse(mirrored as string).reads).toEqual(READS);
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  await context.close();
});

// Supervisor, cycle 44 review. /survey reads the same sessionStorage key for its scan
// hint (loadScanHint, app/survey/page.tsx) and had no guard: `{ "confidence": 0.9 }`
// gave "사진에서 뚜렷하게 보이는 항목이 적어…", a line about a photo with no data behind it.
// The hint is above the concern chips, on question 4, and always has the link to /scan.
async function openConcernsWithScan(page: Page, scan: unknown) {
  await page.addInitScript((value) => {
    localStorage.setItem("aru.lang", "ko");
    sessionStorage.setItem("gyeol_scan", value);
  }, JSON.stringify(scan));
  await page.goto("/survey");
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  for (const [i, choice] of [1, 2, 1].entries()) {
    await expectQuizStep(page, i + 1);
    await page.locator('main [role="group"] button').nth(choice).click();
  }
  await expectQuizStep(page, 4);
}
const pressedConcerns = (page: Page) => page.locator('main [role="group"] button[aria-pressed="true"]');

for (const [name, scan] of [
  ["an object with only a confidence", { confidence: 0.9 }],
  ["an object with only a low confidence", { confidence: 0.2 }],
  ["an object with only an oil level", { oil: 2 }],
  ["a string", "x"],
] as const) {
  test(`/survey gives no photo hint for a session scan that is ${name}`, async ({ page }) => {
    await openConcernsWithScan(page, scan);
    await expect(page.locator('main a[href="/scan"]')).toHaveCount(0);
    expect(await page.locator("main").innerText()).not.toContain("사진");
    await expect(pressedConcerns(page)).toHaveCount(0);
  });
}

test("/survey still gives the photo hint for a session scan a capture wrote", async ({ page }) => {
  await openConcernsWithScan(page, GOOD_SCAN);
  await expect(page.locator('main a[href="/scan"]')).toBeVisible();
  expect(await page.locator("main").innerText()).toContain("사진");
  await expect(pressedConcerns(page)).toHaveCount(3);
});
