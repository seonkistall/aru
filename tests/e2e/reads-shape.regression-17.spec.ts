import { expect, test, type Browser, type Page } from "@playwright/test";
import type { ScanReads, Survey } from "@/lib/recommend";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { textureType } from "@/lib/texture-type";
import { expectQuizStep, openReportTab } from "./support/quiz";

/**
 * Cycle 32 shape-checked `gyeol_survey` at its three reads. In the SAME functions
 * (`loadInitialView` in `app/report/page.tsx`, `loadCareView` in `app/care/page.tsx`)
 * the `gyeol_reads` and `gyeol_scan` values are still `JSON.parse`d with no shape
 * check, and so are the two reads in `app/survey/page.tsx` and the one in
 * `app/studio/page.tsx`.
 *
 * This spec measures what each wrong shape actually does on each screen BEFORE any
 * guard is added, rather than assuming they all break: `/report` renders `reads.oil.value`,
 * `reads.overall`, `reads.headline` and `reads.confidence` directly, while `/care` hands
 * `reads` to `careSummary`, which ignores it. Only what actually breaks is guarded.
 *
 * 2026-12 redesign: /report shows the reading in its camera section on the type step (the
 * values, the narrative, the capture checks) and no longer shows `headline`. /studio no
 * longer reads `gyeol_reads` at all: its card is the texture type, worked out from the
 * survey and `gyeol_scan`. So the /studio cases for a wrong-shaped reads store went, and
 * the ones for a wrong-shaped scan store came, because a scan with one usable number in it
 * can change the type both screens name.
 */

const READS_KEY = "gyeol_reads";
const SCAN_KEY = "gyeol_scan";
const SURVEY_KEY = "gyeol_survey";
const LAST_RESULT_KEY = "aru_last_result";

// A structurally complete SkinReads, used both as the control case (it must still
// render) and as the base every "one field wrong" case below is built from.
const VALID_READS = {
  oil: { value: "유분 적정", level: 0, calm: true },
  pores: { value: "모공 보통", level: 1, calm: false },
  redness: { value: "붉은기 낮음", level: 0, calm: true },
  overall: { value: "전반 안정", level: 0, calm: true },
  headline: "오늘 피부는 안정적이에요",
  narrative: "전반적으로 안정적이에요.",
  confidence: 0.82,
  confidenceLabel: "보통",
  retakeRecommended: false,
  retakeReasons: [],
  signals: [{ label: "빛", ok: true, detail: "빛 충분" }],
  source: "roi-calibrated",
  raw: {},
};
const valid = (patch: Record<string, unknown>) => JSON.stringify({ ...VALID_READS, ...patch });

// Saved before the feel questions, as every survey of that time was. 이슬 on its own; a
// scan with a redness of 2 moves it to 거품.
const VALID_SURVEY: Survey = { type: "지성", concerns: ["모공"], budget: 29000, avoid: [], category: "토너" };
const VALID_SCAN = { oil: 0, redness: 2, pores: 1, confidence: 0.82, retakeRecommended: false, source: "roi-calibrated" };
const typeName = (scan: ScanReads) => TEXTURE_COPY[textureType(VALID_SURVEY, scan).key].name;

// Valid JSON every one, so the try/catch at the read never sees them. The last value is
// whether the camera section is still shown: the guard rejects what the page cannot
// render and keeps a reading whose optional parts are only unfamiliar.
const WRONG_READS: [string, string, boolean][] = [
  ["a number", "5", false],
  ["a string", '"abcdef"', false],
  ["an empty object", "{}", false],
  ["a boolean", "true", false],
  ["an array", "[]", false],
  ["reads whose oil is a string", '{"oil":"많음","pores":"많음","redness":"많음","overall":"보통","headline":"h","confidence":0.8}', false],
  ["reads with oil only", '{"oil":{"value":"유분 적정","calm":true,"level":0}}', false],
  ["reads whose overall is missing", '{"oil":{"value":"a","calm":true,"level":0},"pores":{"value":"b","calm":true,"level":0},"redness":{"value":"c","calm":true,"level":0},"headline":"h","confidence":0.8}', false],
  ["reads whose signals hold a number", valid({ signals: [5] }), false],
  ["reads whose extras hold a number", valid({ extras: [5] }), true],
  ["reads whose retakeReasons hold a number", valid({ retakeReasons: [5] }), true],
  ["reads whose source is not one of the three", valid({ source: "made-up" }), true],
];

const ERROR_BOUNDARY = "앗, 잠깐 멈췄어요";

/** A phone in Korean with these stores, filled before any script runs so the mount effect
 *  reads them on its first pass. Values are raw JSON text. */
async function open(browser: Browser, path: string, stores: { session?: Record<string, string>; local?: Record<string, string> }) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(({ session = {}, local = {} }) => {
    localStorage.setItem("aru.lang", "ko");
    for (const [key, value] of Object.entries(session)) sessionStorage.setItem(key, value);
    for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
  }, stores);
  const page = await context.newPage();
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  return { context, page };
}

const survey = JSON.stringify(VALID_SURVEY);
const cardName = (page: Page) => page.getByTestId("share-card").getByRole("heading");
const revealedName = (page: Page) => page.getByTestId("type-reveal").getByRole("heading", { level: 1 });

/** /report is the report, with a type and with the shop links that are the paying path. */
async function expectReport(page: Page, scan: ScanReads) {
  await expect(revealedName(page)).toHaveText(typeName(scan));
  await openReportTab(page, 1);
  await expect(page.locator('main a[href^="/api/out"]').first()).toBeVisible();
  await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
}

for (const [name, raw, shown] of WRONG_READS) {
  test(`/report survives a reads store holding ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "/report", { session: { [SURVEY_KEY]: survey, [READS_KEY]: raw } });
    await expect(page.getByTestId("type-reveal"), `/report fell into app/error.tsx on ${name}`).toBeVisible();
    await expect(page.getByTestId("camera-reading")).toHaveCount(shown ? 1 : 0);
    // Without a reading the page offers to take one, where the reading would have been.
    await expect(page.locator('main a[href="/scan"]')).toHaveCount(shown ? 0 : 1);
    await expectReport(page, null);
    await context.close();
  });

  test(`/care still offers its merchant path when the reads store holds ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "/care", { session: { [SURVEY_KEY]: survey, [READS_KEY]: raw } });
    await expect(page.locator('[id^="care-merchants-"] button').first(), `/care fell into app/error.tsx on ${name}`).toBeVisible();
    await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
    await context.close();
  });
}

// The same wrong shapes under gyeol_scan, which /report and /care hand to recommend() and,
// with /studio, to textureType().
const WRONG_SCAN: [string, string][] = [
  ["a number", "5"],
  ["a string", '"abcdef"'],
  ["an empty object", "{}"],
  ["a boolean", "true"],
  ["an array", "[]"],
  ["a scan whose oil is a string", '{"oil":"x","redness":0,"pores":0}'],
  // The one number in it is enough to change the type if nobody checks the rest.
  ["a scan with only a redness level", '{"redness":2}'],
];

for (const [name, raw] of WRONG_SCAN) {
  test(`/report and /studio keep the survey's own type when the scan store holds ${name}`, async ({ browser }) => {
    const session = { [SURVEY_KEY]: survey, [SCAN_KEY]: raw };
    const report = await open(browser, "/report", { session });
    await expectReport(report.page, null);
    await report.context.close();

    const studio = await open(browser, "/studio", { session });
    await expect(cardName(studio.page), `/studio on scan ${name}`).toHaveText(typeName(null));
    await expect(studio.page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
    await studio.context.close();
  });

  test(`/survey survives a scan store holding ${name}`, async ({ browser }) => {
    const { context, page } = await open(browser, "/survey", { session: { [SCAN_KEY]: raw } });
    await expectQuizStep(page, 1);
    await expect(page.locator('main [role="group"] button')).toHaveCount(4);
    await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
    await context.close();
  });
}

// What /report mirrors on the way past: loadLastResult feeds `reads` straight back to
// the fresh-tab fallback of all three screens, with no sessionStorage at all.
test("/report, /care and /studio survive the mirrored copy a bad reads store left in localStorage", async ({ browser }) => {
  const local = { [LAST_RESULT_KEY]: `{"survey":${survey},"scan":null,"reads":5,"ts":1758600000000}` };
  const report = await open(browser, "/report", { local });
  await expect(report.page.getByTestId("type-reveal")).toBeVisible();
  await expect(report.page.getByTestId("camera-reading")).toHaveCount(0);
  await expectReport(report.page, null);
  await report.context.close();

  const care = await open(browser, "/care", { local });
  await expect(care.page.locator('[id^="care-merchants-"] button').first()).toBeVisible();
  await care.context.close();

  const studio = await open(browser, "/studio", { local });
  await expect(cardName(studio.page)).toHaveText(typeName(null));
  await studio.context.close();
});

test("/report does not mirror a wrong-shaped reads into localStorage", async ({ browser }) => {
  const { context, page } = await open(browser, "/report", { session: { [SURVEY_KEY]: survey, [READS_KEY]: "5" } });
  // The mirror is written in the same effect that loads the view, so it is there once the
  // report is on screen.
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  const mirrored = await page.evaluate((key) => localStorage.getItem(key), LAST_RESULT_KEY);
  expect(mirrored, "nothing was saved at all").not.toBeNull();
  const parsed = JSON.parse(mirrored as string) as { survey: unknown; reads: unknown };
  expect(parsed.survey).toEqual(VALID_SURVEY);
  expect(parsed.reads, "/report mirrored a wrong-shaped reads into aru_last_result").toBeNull();
  await context.close();
});

// Control: the same screens on a structurally complete reading. If a guard ever rejects a
// real one, this is what fails.
const REAL = { [SURVEY_KEY]: survey, [READS_KEY]: JSON.stringify(VALID_READS), [SCAN_KEY]: JSON.stringify(VALID_SCAN) };

test("/report shows a structurally complete reading, and its scan moves the type", async ({ browser }) => {
  expect(typeName(VALID_SCAN), "the scan has to matter for this to be a control").not.toBe(typeName(null));
  const { context, page } = await open(browser, "/report", { session: REAL });

  const camera = page.getByTestId("camera-reading");
  await expect(camera).toBeVisible();
  for (const { value } of [VALID_READS.oil, VALID_READS.pores, VALID_READS.redness, VALID_READS.overall]) {
    await expect(camera.locator("dd").filter({ hasText: value })).toHaveCount(1);
  }
  await expect(camera).toContainText(VALID_READS.narrative);
  // `confidence` is the distance from the cut points; on screen it read as "82% right".
  await expect(camera).not.toContainText("%");
  await expectReport(page, VALID_SCAN);
  await context.close();
});

test("/studio draws the type with a real scan in it, and none of the reading's words", async ({ browser }) => {
  const { context, page } = await open(browser, "/studio", { session: REAL });
  await expect(cardName(page)).toHaveText(typeName(VALID_SCAN));
  // The card goes to other people; what the camera read stays on this phone.
  const card = page.getByTestId("share-card");
  for (const words of [VALID_READS.oil.value, VALID_READS.pores.value, VALID_READS.redness.value, VALID_READS.overall.value, VALID_READS.headline, VALID_READS.narrative]) {
    await expect(card).not.toContainText(words);
  }
  await context.close();
});
