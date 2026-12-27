import { expect, test, type Page } from "@playwright/test";
import { finishQuiz, openReportTab } from "./support/quiz";

/**
 * The funnel in a browser that refuses `sessionStorage`.
 *
 * The defect this pins: `/survey`'s submit wrote the answers with
 * `sessionStorage.setItem` and, on a throw, showed
 * "설문을 저장하지 못했어요…" and returned; `/report` and `/care` read the same answers
 * back out of `sessionStorage` and nowhere else. So the funnel ENDED at `/survey` —
 * no report, no merchant link. Measured on a production build at 360x800 in `ko`,
 * before the fix: submit stayed on `/survey` with the error shown in all three
 * blocked modes below, a hand-typed `/report` rendered the error boundary (getItem
 * blocked) or bounced back to `/survey` (setItem only), and `/care` had 0 merchant
 * panels in all three.
 *
 * Three modes, because browsers break this three different ways:
 *   - `both`   — `getItem` and `setItem` throw (an in-app browser, a blocked store)
 *   - `set`    — only `setItem` throws (a full quota)
 *   - `access` — touching `window.sessionStorage` throws, which is what Chrome with
 *                "block all cookies" does
 *
 * `both` and `set` are installed on `Storage.prototype`, which `localStorage` shares,
 * so each of those contexts gets a Map-backed `localStorage` put back: the assertions
 * below are about the sessionStorage fallback and must not be satisfied by
 * `loadLastResult()`. In `access` only the sessionStorage property is taken away, so
 * `localStorage` is the real one — which is why that mode, and only that mode,
 * survives the reload at the end.
 *
 * No merchant redirect is ever followed: `window.open` is replaced by a collector and
 * every `/api/out` request is fulfilled locally.
 *
 * 2026-12 redesign: the survey is five questions, /report shows the type first and the
 * products behind a tab, /care is reached from the tab bar, and /studio now draws the type
 * from the same answers, so it is walked too.
 */

type Mode = "none" | "both" | "set" | "access";

// Serialised into the page by addInitScript, so nothing from this module's scope
// exists inside it and every key is a literal.
function breakStorage(mode: Mode) {
  const blocked = () => {
    const error = new Error("blocked");
    error.name = "SecurityError";
    throw error;
  };
  if (mode === "access") {
    Object.defineProperty(window, "sessionStorage", { configurable: true, get: blocked });
  } else if (mode === "both") {
    Storage.prototype.setItem = blocked;
    Storage.prototype.getItem = blocked;
  } else if (mode === "set") {
    Storage.prototype.setItem = blocked;
  }
  if (mode === "both" || mode === "set") {
    const memory = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => ({
        getItem: (key: string) => (memory.has(String(key)) ? memory.get(String(key)) : null),
        setItem: (key: string, value: string) => void memory.set(String(key), String(value)),
        removeItem: (key: string) => void memory.delete(String(key)),
        clear: () => memory.clear(),
        key: (index: number) => [...memory.keys()][index] ?? null,
        get length() {
          return memory.size;
        },
      }),
    });
  }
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

const CARE_DEAD_END = "아직 고른 제품이 없어요";
const STUDIO_DEAD_END = "먼저 내 제형을 찾아 주세요";
const ERROR_BOUNDARY = "앗, 잠깐 멈췄어요";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(600);
}

async function openContext(browser: import("@playwright/test").Browser, mode: Mode) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(breakStorage, mode);
  await context.route("**/api/out*", (route) => route.fulfill({ status: 204, body: "" }));
  return context;
}

const productCards = (page: Page) => page.getByTestId("product-card");
const shopLinks = (page: Page) => page.locator('main a[href^="/api/out"]');
const carePanels = (page: Page) => page.locator('[id^="care-merchants-"]');
/** The bar at the bottom of the screen. Its links are client-side navigations, which keep
 *  the JS modules alive, and that is what the in-memory fallback rides on. */
const tabBar = (page: Page, href: string) => page.getByRole("navigation").locator(`a[href="${href}"]`);

for (const mode of ["both", "set", "access"] as const) {
  test(`a visitor whose sessionStorage throws (${mode}) still reaches the report and the products`, async ({ browser }) => {
    const context = await openContext(browser, mode);
    const page = await context.newPage();

    await page.goto("/survey");
    await settle(page);
    // The quiz's own navigation, not a hand-typed URL: this is the step that used to end
    // here. `finishQuiz` waits for /report and for the type on it.
    await finishQuiz(page);
    // The quiz says so in an alert when it could not keep the answers.
    await expect(page.locator('main [role="alert"]')).toHaveCount(0);
    await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);

    await openReportTab(page, 1);
    // One shop link per product card: the paying path.
    await expect(productCards(page).first()).toBeVisible();
    const picks = await productCards(page).count();
    await expect(shopLinks(page)).toHaveCount(picks);

    await tabBar(page, "/care").click();
    await page.waitForURL("**/care");
    await expect(carePanels(page)).toHaveCount(picks);
    await expect(page.getByText(CARE_DEAD_END)).toHaveCount(0);
    await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);

    // Back to the report, which still has the answers, and on to the card made from them.
    await tabBar(page, "/report").click();
    await page.waitForURL("**/report");
    await openReportTab(page, 0);
    await page.locator('main a[href="/studio"]').click();
    await page.waitForURL("**/studio");
    await expect(page.getByRole("group").getByRole("button")).toHaveCount(2);
    await expect(page.getByText(STUDIO_DEAD_END)).toHaveCount(0);

    // Nothing opened a merchant tab.
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length)).toBe(0);

    // The limit, pinned rather than left to be assumed: a full document load drops
    // the in-memory copy. `access` keeps a real localStorage, so `loadLastResult()`
    // brings the result back there and only there.
    await page.goto("/care");
    await settle(page);
    await expect(carePanels(page)).toHaveCount(mode === "access" ? picks : 0);
    await expect(page.getByText(CARE_DEAD_END)).toHaveCount(mode === "access" ? 0 : 1);

    await context.close();
  });
}

test("a browser whose storage works is unchanged", async ({ browser }) => {
  const context = await openContext(browser, "none");
  const page = await context.newPage();

  await page.goto("/survey");
  await settle(page);
  await finishQuiz(page);

  await openReportTab(page, 1);
  await expect(productCards(page).first()).toBeVisible();
  const picks = await productCards(page).count();
  await expect(shopLinks(page)).toHaveCount(picks);

  await tabBar(page, "/care").click();
  await page.waitForURL("**/care");
  await expect(carePanels(page)).toHaveCount(picks);
  // And here the reload survives, because sessionStorage holds the answers. The saved
  // result is taken away first, or it would bring them back by itself.
  await page.evaluate(() => localStorage.removeItem("aru_last_result"));
  await page.reload();
  await settle(page);
  await expect(carePanels(page)).toHaveCount(picks);
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length)).toBe(0);

  await context.close();
});
