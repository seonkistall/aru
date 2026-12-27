import { expect, test, type Browser, type Page } from "@playwright/test";
import { openReportTab } from "./support/quiz";

/**
 * A malformed `gyeol_survey` takes BOTH revenue screens, and /report makes it permanent.
 *
 * `/report` and `/care` each read `sessionStorage["gyeol_survey"]` inside a
 * `try { JSON.parse } catch { return null }` and then hand the result straight to
 * `recommend(survey, scan)`. The catch only covers the parse: a value that parses to the
 * WRONG SHAPE sails past it and `recommend` throws at `survey.concerns` / `survey.avoid`
 * inside the mount effect, so `app/error.tsx` replaces the page — and with it every
 * `/api/out` link on `/report` and every merchant button on `/care`, which is the whole
 * of the paying path.
 *
 * `/report` also mirrors the value on the way past: `loadInitialView` calls
 * `saveLastResult({ survey, ... })` on the line BEFORE `recommend(survey, scan)`, so the
 * bad survey is written to `localStorage["aru_last_result"]` before the throw. After that
 * the fresh-tab fallback in both pages (`loadLastResult`) re-reads it forever — the third
 * case below is that state, with no sessionStorage at all.
 *
 * Fixed by one shape check at the three reads (`isSurvey` in `lib/recommend.ts`): the
 * pages fall back to the path they already have for "no survey yet" — `/report` redirects
 * to `/survey`, `/care` shows its own empty state with the scan CTA — and the mirror is
 * never written.
 *
 * REDESIGN, 2026-12. The empty /care sends people to the quiz now, not to the camera, and
 * the products are behind /report's second tab. The survey also has one more field, `feel`,
 * which every survey saved before the redesign lacks and `isSurvey` does not look at: the
 * last two tests hold that a missing or a broken one costs the visitor nothing, because the
 * texture is then worked out from the skin type.
 */

const SURVEY_KEY = "gyeol_survey";
const LAST_RESULT_KEY = "aru_last_result";

// Valid JSON every one, so the try/catch at the read never sees them.
const WRONG_SHAPES: [string, string][] = [
  ["null", "null"],
  ["a number", "5"],
  ["a string", '"abcdef"'],
  ["an empty object", "{}"],
  ["a boolean", "true"],
  ["an array", "[]"],
  ["a survey with no avoid list", '{"type":"지성","concerns":["모공"],"budget":30000,"category":"토너"}'],
  ["a survey whose concerns is a string", '{"type":"지성","concerns":"모공","budget":30000,"avoid":[],"category":"토너"}'],
];

async function settle(page: Page) {
  // Both pages read the store in a mount effect, so the first paint is the loading
  // shell either way. Two animation frames put the assertions after that effect.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

/** /care's own answer to "no survey yet": not the error screen, no product, and one filled
 *  way to the quiz, which is how somebody gets to the shops. app/error.tsx has a retry and a
 *  link home, and no link to the quiz. */
async function expectWayToThePicks(page: Page, name: string) {
  await expect(page.getByText("앗, 잠깐 멈췄어요"), `/care fell into app/error.tsx on ${name}`).toHaveCount(0);
  await expect(
    page.locator('main a.btn-ink[href="/survey"]'),
    `/care showed neither its picks nor its empty state on ${name}`,
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByTestId("care-product")).toHaveCount(0);
}

async function openWith(browser: Browser, path: string, raw: string) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(
    ([surveyKey, value]) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem(surveyKey, value);
    },
    [SURVEY_KEY, raw] as const,
  );
  const page = await context.newPage();
  await page.goto(path);
  await settle(page);
  return { context, page };
}

for (const [name, raw] of WRONG_SHAPES) {
  test(`/report survives a survey store holding ${name}`, async ({ browser }) => {
    const { context, page } = await openWith(browser, "/report", raw);

    await expect(page.getByText("앗, 잠깐 멈췄어요"), `/report fell into app/error.tsx on ${name}`).toHaveCount(0);
    // The page's own "no usable survey" path, which it already had.
    await expect(page, `/report did not reach the survey on ${name}`).toHaveURL(/\/survey$/);
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");

    // And the bad value was not mirrored into localStorage on the way past, so the
    // next tab session is not born broken.
    const mirrored = await page.evaluate((key) => localStorage.getItem(key as string), LAST_RESULT_KEY);
    expect(mirrored, `/report mirrored ${name} into ${LAST_RESULT_KEY}`).toBeNull();

    await context.close();
  });

  test(`/care still offers its merchant path when the survey store holds ${name}`, async ({ browser }) => {
    const { context, page } = await openWith(browser, "/care", raw);

    await expectWayToThePicks(page, name);

    await context.close();
  });
}

test("/care survives the mirrored copy a broken /report left in localStorage", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(
    ([lastResultKey]) => {
      localStorage.setItem("aru.lang", "ko");
      // Exactly what saveLastResult writes on the line before recommend() throws.
      localStorage.setItem(
        lastResultKey as string,
        JSON.stringify({ survey: 5, scan: null, reads: null, ts: 1758600000000 }),
      );
    },
    [LAST_RESULT_KEY] as const,
  );
  const page = await context.newPage();
  await page.goto("/care");
  await settle(page);

  await expectWayToThePicks(page, "a mirrored bad survey");

  await context.close();
});

const OLD_SURVEY = { type: "지성", concerns: ["모공"], budget: 30000, avoid: [], category: "토너" };

// The first one is what the redesign found on people's phones, and the other two have to
// come to the same products as it does.
const FEELS: [string, object][] = [
  ["no feel answers", OLD_SURVEY],
  ["feel answers that are not an object", { ...OLD_SURVEY, feel: "x" }],
  ["feel answers no question offers", { ...OLD_SURVEY, feel: { bare: 9, noon: -1, react: null } }],
];

test("/report keeps its shop links on a survey with missing or broken feel answers", async ({ browser }) => {
  let expected: (string | null)[] | null = null;
  for (const [name, survey] of FEELS) {
    const { context, page } = await openWith(browser, "/report", JSON.stringify(survey));
    await expect(page.getByTestId("type-reveal"), `/report did not show a type on ${name}`).toBeVisible();
    await openReportTab(page, 1);
    const links = page.locator('a[href^="/api/out"]');
    await expect(links, `/report lost its shop links on ${name}`).toHaveCount(3);
    const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")));
    expect(hrefs, `/report picked other products on ${name}`).toEqual((expected ??= hrefs));
    await context.close();
  }
});

test("/care keeps its shop buttons on a survey with missing or broken feel answers", async ({ browser }) => {
  let expected: string[] | null = null;
  for (const [name, survey] of FEELS) {
    const { context, page } = await openWith(browser, "/care", JSON.stringify(survey));
    const panels = page.locator('[id^="care-merchants-"]');
    await expect(panels.locator("button"), `/care lost its shop buttons on ${name}`).toHaveCount(3);
    const ids = await panels.evaluateAll((all) => all.map((panel) => panel.id));
    expect(ids, `/care picked other products on ${name}`).toEqual((expected ??= ids));
    await context.close();
  }
});
