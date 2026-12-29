import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { recommend, type ScanReads, type Survey } from "@/lib/recommend";
import { openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * The returning visitor's path, seeded the way a returning visitor actually arrives:
 * localStorage only, no sessionStorage. `/` renders `ReturnBanner` when
 * `hasLastResult()` is true, and `/report` in a fresh tab falls back to
 * `loadLastResult()` (`loadInitialView`, `app/report/page.tsx`).
 *
 * The defect this pins: `recommend()` never leaves `survey.category` — every
 * relaxation step in `lib/recommend.ts` filters `inCategory` — so a stored survey
 * naming a category the catalogue no longer stocks returns `picks: []`.
 * `isSurvey` keeps that record on purpose (`tests/survey-shape.test.ts`, "accepts a
 * survey naming a category this build no longer ships"), and its comment says
 * "/report renders its no-picks branch". There was no such branch: the grid rendered
 * nothing, the compare block needs two picks, and the commerce section — which also
 * carries the only /care hand-off on the step — was behind `top &&`. Measured before
 * the fix: 4 `/api/out` links and 9 anchors on the picks step became 0 and 4.
 *
 * `aru_last_result`'s envelope has never changed shape (`git log -- lib/last-result.ts`);
 * what older builds wrote differently is its CONTENTS, so the two legacy cases below
 * are a truthy non-survey (pre-cycle-32, when the guard was a truthiness check) and a
 * wrong-shaped `reads` (pre-cycle-33). Both must still land on a live screen.
 *
 * 2026-12 redesign: the return panel offers the weekly log and the result, and a new scan
 * moved from it to the tab bar. The products tab has one shop link per card, so three
 * where there were four (the summary's own link is gone), and the kind and price are chips
 * on it: with no picks, the row of kinds is a third way out and the shortest one. The shop
 * hand-off to /care is in the tab bar when there are picks and in the empty state when
 * there are none.
 */

// The survey the app writes, and the same survey with a category no SKU declares.
// `grep -o 'category: "[^"]*"' lib/skus.ts | sort | uniq -c` lists the eight the
// catalogue stocks; 앰플 is not one of them, and neither is it in `CATEGORIES`
// (`lib/survey-start.ts`), so only a stored record can carry it.
const SURVEY: Survey = { type: "복합성", concerns: ["모공", "붉은기"], budget: 29000, avoid: ["향료"], category: "세럼" };
const SURVEY_DROPPED_CATEGORY = { ...SURVEY, category: "앰플" };

const SCAN: ScanReads = { oil: 2, redness: 1, pores: 1, confidence: 0.82, retakeRecommended: false, source: "roi" };

// Every string here is what the real generators in `lib/skin.ts` produce for
// oil level 2 / redness 1 / pores 1 at confidence 0.82 — `headlineFor`,
// `narrativeFor`, `overallFor`, `confidenceLabel`, `buildSignals` and the two
// `extras` — so the record is one this build could have written, not an invented one.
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
  extras: [
    { label: "톤 균일감", value: "고르게 보여요", calm: true, note: "이마와 볼 밝기가 비슷하게 읽혔어요." },
    { label: "T존 반사광", value: "보통", calm: true, note: "이마에 옅은 반사가 보여요." },
  ],
};

const ERROR_BOUNDARY = tIn("ko", "앗, 잠깐 멈췄어요");

// localStorage ONLY. sessionStorage is deliberately untouched: a returning visitor
// opens a new tab, and it is the empty sessionStorage that sends both revenue screens
// down the saved-result fallback.
// The keys are literals inside the function because `addInitScript` serialises it and
// runs it in the page, where nothing from this module's scope exists.
function seedLocalOnly(record: string | null) {
  localStorage.setItem("aru.lang", "ko");
  if (record !== null) localStorage.setItem("aru_last_result", record);
}

/** For an assertion that something is NOT there: whatever mounts late has mounted. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
}

async function open(page: Page, record: string | null) {
  await page.addInitScript(seedLocalOnly, record);
  await page.goto("/");
}

/** `/`, then `/report`, then its products tab, the way the return panel leads there. */
async function openPicks(page: Page, record: string) {
  await open(page, record);
  await expect(page.getByTestId("return-banner"), "/ does not offer the saved result").toBeVisible();
  await page.getByTestId("return-banner").locator('a[href="/report"]').click();
  await page.waitForURL("**/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  await openReportTab(page, 1);
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
}

const cards = (page: Page) => page.getByTestId("product-card");
const shopLinks = (page: Page) => page.locator('a[href^="/api/out"]');
const empty = (page: Page) => page.getByTestId("report-picks-empty");
const tabBarLink = (page: Page, href: string) => page.getByRole("navigation").locator(`a[href="${href}"]`);

/** The paying path: the products these answers and this reading give, one shop link each. */
async function expectShops(page: Page, scan: ScanReads) {
  const picks = recommend(SURVEY, scan).picks.map((pick) => pick.sku.id);
  expect(picks).toHaveLength(3);
  await expect(cards(page)).toHaveCount(picks.length);
  await expect(shopLinks(page)).toHaveCount(picks.length);
  for (const [i, id] of picks.entries()) {
    await expect(cards(page).nth(i).locator('a[href^="/api/out"]')).toHaveAttribute("href", new RegExp(`[?&]sku=${id}(&|$)`));
  }
  await expect(tabBarLink(page, "/care")).toBeVisible();
  // The empty state is NOT rendered when there are picks.
  await expect(empty(page)).toHaveCount(0);
}

test("a saved result whose category the catalogue dropped keeps a live picks step", async ({ page }) => {
  await openPicks(page, JSON.stringify({ survey: SURVEY_DROPPED_CATEGORY, scan: SCAN, reads: READS, ts: Date.now() }));

  // What must NOT happen is the step becoming a dead end. Both ways out are links.
  // Scoped to the empty state: the tab bar carries a `/care` link of its own, so a bare
  // count would pass with no empty state at all.
  // Visible, not merely present: a count passed with the empty state set to
  // `display: none` (supervisor, cycle 43 review).
  await expect(empty(page).locator('a[href="/survey"]')).toBeVisible();
  await expect(empty(page).locator('a[href="/care"]')).toBeVisible();
  // There is nothing to buy, which is honest.
  await expect(shopLinks(page)).toHaveCount(0);
  // Still the report, not a blank screen.
  await expect(page.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");

  await fontsReady(page);
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(width[0], "the no-picks step overflows 360px").toBe(width[1]);

  // The kind they had is not one of the chips, so none is pressed, and any of them works.
  const kinds = page.getByRole("group", { name: tIn("ko", "제품 종류") }).getByRole("button");
  await expect(kinds.and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
  await kinds.filter({ hasText: tIn("ko", SURVEY.category) }).click();
  await expectShops(page, SCAN);
});

test("the empty step's way to /care is not a dead end either", async ({ page }) => {
  await openPicks(page, JSON.stringify({ survey: SURVEY_DROPPED_CATEGORY, scan: SCAN, reads: READS, ts: Date.now() }));
  await empty(page).locator('a[href="/care"]').click();
  await page.waitForURL("**/care");
  await expect(page.locator('main a[href="/survey"]')).toBeVisible();
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
});

// Nothing reads `ts`, so a record from two months ago opens the same shops as today's.
for (const [age, days] of [["today", 0], ["60 days ago", 60]] as const) {
  test(`a saved result in the current shape, from ${age}, still reaches a shop for every pick`, async ({ page }) => {
    const ts = Date.now() - days * 24 * 60 * 60 * 1000;
    await openPicks(page, JSON.stringify({ survey: SURVEY, scan: SCAN, reads: READS, ts }));
    await expectShops(page, SCAN);

    // And the panel they came in by has a new scan within reach.
    await page.goto("/");
    await expect(page.getByTestId("return-banner")).toBeVisible();
    await expect(tabBarLink(page, "/scan")).toBeVisible();
  });
}

test("a pre-cycle-32 record whose survey is a truthy non-survey lands on /survey, not a dead /report", async ({ page }) => {
  await open(page, JSON.stringify({ survey: "abcdef", scan: null, reads: null, ts: Date.now() }));
  await settle(page);
  // No panel: there is nothing to continue. The first-visit page instead.
  await expect(page.getByTestId("return-banner")).toHaveCount(0);
  await expect(page.locator('[data-primary-action="scan"]')).toBeVisible();

  await page.goto("/report");
  await page.waitForURL("**/survey");
  await expect(page.getByRole("progressbar")).toBeVisible();
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
});

test("a pre-cycle-33 record with a wrong-shaped reads keeps the report and its links", async ({ page }) => {
  await openPicks(page, JSON.stringify({ survey: SURVEY, scan: SCAN, reads: { oil: { value: "유분 많음", level: 2 } }, ts: Date.now() }));
  await expectShops(page, SCAN);

  // The first step, which is where the reading would be drawn, goes without it.
  await openReportTab(page, 0);
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  await expect(page.getByTestId("camera-reading")).toHaveCount(0);
});

test("nothing stored: /report goes to /survey, and /care still leads to the quiz and to a scan", async ({ page }) => {
  await open(page, null);
  await settle(page);
  await expect(page.getByTestId("return-banner")).toHaveCount(0);

  await page.goto("/report");
  await page.waitForURL("**/survey");
  await expect(page.getByRole("progressbar")).toBeVisible();

  await page.goto("/care");
  await expect(page.locator('main a[href="/survey"]')).toBeVisible();
  await expect(tabBarLink(page, "/scan")).toBeVisible();
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
});
