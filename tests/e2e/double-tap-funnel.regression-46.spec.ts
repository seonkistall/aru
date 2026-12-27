import { expect, test, type Browser, type Page } from "@playwright/test";
import { answerQuiz, expectQuizStep, finishQuiz, openReportTab, quizAction } from "./support/quiz";

/**
 * One double-tap must count once.
 *
 * The defect this pins, measured on a production build at 360x800 in `ko` before the
 * fix, one `dblclick` per surface:
 *
 *   /survey submit        survey_completed=2
 *   /care purchase        window.open=2  commerce_clicked=2
 *   /report summary       tabs=2         commerce_clicked=2
 *   /report product card  tabs=2         commerce_clicked=2
 *
 * What a duplicate cost: a second merchant tab, a second `/api/out` request, a second
 * care-intent row on `/care`, and a doubled raw event log. It did not move a conversion
 * rate — `summarizeFunnel` (`lib/funnel.ts`) counts distinct sessions per step — so these
 * tests count raw events, which is where the duplicate showed.
 *
 * Two different fixes, because the two halves are different defects.
 * `/survey`'s submit has a route change in flight and uses a `useRef` flag
 * (`app/survey/page.tsx`). The three click surfaces have nothing in flight — `/care`'s
 * `openCareLink` MUST call `window.open` synchronously inside the click gesture, and the
 * two `<a target="_blank">` links are the browser's own navigation — so they share a
 * short synchronous time window keyed by href (`lib/tap-guard.ts`, unit-tested with fake
 * timers in `tests/tap-guard.test.ts`). On the two anchors the second tab is the
 * browser's own doing, so the handler cancels the navigation as well as the duplicate
 * event; `href`, `target` and `rel` are untouched.
 *
 * The deliberate taps are the half that matters as much as the dedupe: a second click
 * after the window must still open and must still record. A guard that swallows a
 * visitor's real second visit to a merchant would trade one wrong number for another.
 *
 * 2026-12 redesign: /report's summary link is gone, and its cases with it; the product
 * card's link is the only shop link there. /survey asks one question per screen, with the
 * next question's answers and buttons where the last ones were, so a double tap has one
 * more way to go wrong: its second half answers, or submits, a question nobody has read.
 * /survey therefore ignores a press in the first 350 ms of a question.
 *
 * No merchant redirect is ever followed: `window.open` is replaced by a collector, every
 * `/api/out` request is fulfilled locally, and so is every host in `ALLOWED_HOSTS`.
 */

const FUNNEL_KEY = "aru_funnel_events_v1";

// Every merchant host `lib/commerce.ts` allows, so a real network request can never
// leave this suite even if a link's href changes shape.
const MERCHANT_HOSTS = [
  "https://www.oliveyoung.co.kr/**",
  "https://search.shopping.naver.com/**",
  "https://www.coupang.com/**",
  "https://www.google.com/**",
];

// Wider than TAP_GUARD_WINDOW_MS (800 ms) in lib/tap-guard.ts. Hard-coded rather than
// imported so a change to the constant has to be made here too, deliberately.
const AFTER_WINDOW_MS = 1100;

const STUB = { status: 200, contentType: "text/html", body: "<html><body>merchant stub</body></html>" };

// Serialised into the page, so nothing from this module's scope exists inside it.
function installProbe() {
  try {
    localStorage.setItem("aru.lang", "ko");
  } catch {
    /* the language falls back to the browser's, which these assertions do not read */
  }
  (window as unknown as { __opened: string[] }).__opened = [];
  window.open = ((url?: string | URL) => {
    (window as unknown as { __opened: string[] }).__opened.push(String(url));
    return null;
  }) as typeof window.open;
}

async function openContext(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(installProbe);
  await context.route("**/api/out*", (route) => route.fulfill(STUB));
  for (const host of MERCHANT_HOSTS) await context.route(host, (route) => route.fulfill(STUB));
  return context;
}

async function settle(page: Page) {
  // The server's page is English and dead until React has taken it over, which is also when
  // it turns Korean; a tap before that is lost.
  await expect(page.locator("html")).toHaveAttribute("lang", "ko", { timeout: 20_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
}

/** How many events of one kind the device store holds. `-1` if it is not a list. */
async function countKind(page: Page, kind: string) {
  return page.evaluate(([key, k]) => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(raw)) return -1;
      return raw.filter((event: { kind?: string }) => event && event.kind === k).length;
    } catch {
      return -1;
    }
  }, [FUNNEL_KEY, kind] as const);
}

async function openedCount(page: Page) {
  return page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length);
}

// The /survey answers behind the /care and /report cases, put there directly: those cases
// are about a shop link and not about the quiz.
const SURVEY = { type: "복합성", concerns: ["모공"], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };

async function openWithSurvey(browser: Browser, path: string) {
  const context = await openContext(browser);
  await context.addInitScript((survey) => sessionStorage.setItem("gyeol_survey", survey), JSON.stringify(SURVEY));
  const page = await context.newPage();
  await page.goto(path);
  await settle(page);
  return { context, page };
}

const options = (page: Page) => page.locator('main [role="group"] button');
const draft = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("aru_survey_draft_v1") ?? "null"));

test("a double-tap on /survey's last button records survey_completed once", async ({ browser }) => {
  const context = await openContext(browser);
  const page = await context.newPage();

  await page.goto("/survey");
  await settle(page);
  await answerQuiz(page);
  // Past the moment in which question 5 ignores every press, so that the flag alone is
  // what stops the second one.
  await expectQuizStep(page, 5);
  await quizAction(page).dblclick();
  await page.waitForURL("**/report", { timeout: 20_000 });
  await settle(page);

  expect(await countKind(page, "survey_completed")).toBe(1);

  await context.close();
});

test("a visitor who goes back to /survey and submits again still records a second survey_completed", async ({ browser }) => {
  const context = await openContext(browser);
  const page = await context.newPage();

  await page.goto("/survey");
  await settle(page);
  await finishQuiz(page);
  expect(await countKind(page, "survey_completed")).toBe(1);

  // A fresh mount is a fresh in-flight flag. The guard must not become a latch that
  // ends the funnel for anyone who edits their answers. By the page's own link, which
  // keeps the JavaScript of the first visit, as a visitor's does.
  await page.locator('main a[href="/survey"]').click();
  await page.waitForURL("**/survey");
  await finishQuiz(page);

  expect(await countKind(page, "survey_completed")).toBe(2);

  await context.close();
});

test("a double-tap on an answer or on next does not answer or submit the question after it", async ({ browser }) => {
  const context = await openContext(browser);
  const page = await context.newPage();
  await page.goto("/survey");
  await settle(page);

  // Question 1 to 2 and 2 to 3: the next question has an answer under the same finger.
  for (const step of [1, 2]) {
    await expectQuizStep(page, step);
    await options(page).nth(1).dblclick();
    await expectQuizStep(page, step + 1);
    await expect(page.locator('main [role="group"] button[aria-pressed="true"]')).toHaveCount(0);
  }
  expect(await draft(page)).toMatchObject({ bare: 1, noon: 1, react: null, step: 2 });

  // 3 to 4: a chip can be there, and a chip pressed by accident is easy to miss.
  for (const answer of [0, 1, 2]) {
    await options(page).nth(answer).dblclick();
    await expectQuizStep(page, 4);
    await expect(page.locator('main [role="group"] button[aria-pressed="true"]')).toHaveCount(0);
    if (answer < 2) {
      await page.locator("main button.link").click();
      await expectQuizStep(page, 3);
    }
  }

  // 4 to 5: the button that finishes the quiz is where "next" was.
  await quizAction(page).dblclick();
  await expectQuizStep(page, 5);
  await expect(page).toHaveURL(/\/survey$/);
  expect(await countKind(page, "survey_completed")).toBe(0);

  await context.close();
});

test("a double-tap on the previous-question button goes back one question, not two", async ({ browser }) => {
  const context = await openContext(browser);
  const page = await context.newPage();
  await page.goto("/survey");
  await settle(page);
  for (const step of [1, 2, 3]) {
    await expectQuizStep(page, step);
    await options(page).nth(1).click();
  }
  await expectQuizStep(page, 4);
  await page.locator("main button.link").dblclick();
  await expectQuizStep(page, 3);

  await context.close();
});

// The first shop of the first product, which is the dark button on the first screen.
const careShop = (page: Page) => page.locator('[id^="care-merchants-"] button').first();
const intents = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("gyeol_care_intents") ?? "[]").length as number);

test("a double-tap on /care's purchase link opens one tab and records commerce_clicked once", async ({ browser }) => {
  const { context, page } = await openWithSurvey(browser, "/care");

  await careShop(page).dblclick();
  await page.waitForTimeout(900);

  expect(await openedCount(page)).toBe(1);
  expect(await countKind(page, "commerce_clicked")).toBe(1);
  expect(await intents(page), "one row in the click log /privacy counts").toBe(1);

  await context.close();
});

test("a deliberate second tap on /care after the guard window opens again and records again", async ({ browser }) => {
  const { context, page } = await openWithSurvey(browser, "/care");

  await careShop(page).click();
  await page.waitForTimeout(AFTER_WINDOW_MS);
  await careShop(page).click();
  await page.waitForTimeout(600);

  expect(await openedCount(page)).toBe(2);
  expect(await countKind(page, "commerce_clicked")).toBe(2);
  expect(await intents(page)).toBe(2);

  await context.close();
});

async function openProducts(browser: Browser) {
  const { context, page } = await openWithSurvey(browser, "/report");
  await openReportTab(page, 1);
  const tabs: Page[] = [];
  context.on("page", (opened) => tabs.push(opened));
  const link = page.locator('main a[target="_blank"][href*="placement=report_product"]').first();
  await expect(link).toBeVisible();
  return { context, page, link, tabs };
}

test("a double-tap on /report's product card link opens one tab and records commerce_clicked once", async ({ browser }) => {
  const { context, page, link, tabs } = await openProducts(browser);

  await link.dblclick();
  await page.waitForTimeout(1200);

  expect(tabs.length).toBe(1);
  expect(await countKind(page, "commerce_clicked")).toBe(1);

  await context.close();
});

test("a deliberate second tap on /report's product card link after the guard window opens again and records again", async ({ browser }) => {
  const { context, page, link, tabs } = await openProducts(browser);

  await link.click();
  await page.waitForTimeout(AFTER_WINDOW_MS);
  // The first tab took the focus; the visitor comes back to this one.
  await page.bringToFront();
  await link.click();
  await page.waitForTimeout(900);

  expect(tabs.length).toBe(2);
  expect(await countKind(page, "commerce_clicked")).toBe(2);

  await context.close();
});
