import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { openReportTab } from "./support/quiz";
import {
  ALLOWLISTED_OVERRIDE,
  BLOCKED_OVERRIDE,
  SWITCH_ON_SERVER_LOG,
  SWITCH_ON_SKU,
} from "./support/commerce-switch-on";

/**
 * An end-to-end dry run of the owner's revenue switch-on, on a production server.
 *
 * `docs/commerce-partnership-playbook.md` tells the owner that signing an affiliate
 * programme means setting two environment variables in the same deploy:
 * `COMMERCE_LINK_OVERRIDES_JSON`, read on the server for every out-click, and
 * `NEXT_PUBLIC_COMMERCE_AFFILIATE=on`, inlined into the client bundle at build time.
 * `tests/commerce.test.ts` covers the parsing of the first in isolation. Until this spec
 * nothing ran the pair together: no test had ever started a production server with both
 * set and asked what a visitor's click actually does. The two halves fail in opposite
 * directions: an override the allowlist silently drops earns nothing while the disclosure
 * claims a commission, and a disclosure that never flips leaves a live affiliate link
 * described to users as one ARU takes nothing from.
 *
 * `tests/e2e/care-first-merchant-link.regression-38.spec.ts` says in its own comment that
 * cycle 57's run with the flag set "did NOT establish that the flag reached the browser
 * through a production build". That is what the disclosure tests below establish.
 *
 * The environment comes from `playwright.mobile.config.ts`, which starts a SECOND server
 * for this file on its own port, out of its own build directory, on every run of the
 * suite. It is not conditional: a spec that skips itself when the variables are absent
 * would leave the owner's real configuration the one arrangement nobody ever exercises.
 * The cost is one extra `next build` per gate run, concurrent with the gate's own.
 *
 * Nothing here ever follows a redirect. Every assertion reads the `Location` header of a
 * 302 with `maxRedirects: 0`; no request leaves the container, and both override URLs are
 * invented — `DRYRUN000000` is not a goods number and `/a/dryrun` is not a partner link.
 *
 * REDESIGN, 2026-12. A card used to open with 올리브영 in every language and one sentence
 * stood over all the shops of a product. Now the language decides (`lib/shop-link.ts`):
 *   ko      올리브영 first; on /care the toggle adds 네이버, 쿠팡 and then the web search
 *   others  the web search first; on /care the toggle adds 올리브영, 네이버 and 쿠팡
 * and the disclosure belongs to the group of shops it stands over (`shopGroups` in
 * app/care/page.tsx). The web search pays nobody, switch on or off, so it keeps a sentence
 * of its own that says so. That moves two things in here. The affiliate sentence is on
 * /report and on /care at once in Korean, and in English only on /care after the toggle.
 * And "no commission" is right over the web search and wrong over a shop, so the tests look
 * at the sentence directly above each link and not only at what the page contains.
 */

const SURVEY = { type: "복합성", concerns: ["모공", "유분"], budget: 25000, avoid: [], category: "토너" };

type Lang = "ko" | "en";

/** `recommend()` returns tn2, tn1, tn3 for SURVEY, so the overridden sku is on both pages. */
const REPORT_HREF = `/api/out?sku=${SWITCH_ON_SKU}&merchant=oliveyoung&placement=report_product`;
const careHref = (lang: Lang, merchant: string) => `/api/out?sku=${SWITCH_ON_SKU}&merchant=${merchant}&placement=care_${lang}`;

/** The four parameters `addCommerceTracking()` appends, in the order it sets them. */
const EXPECTED_AFFILIATE_LOCATION =
  `${ALLOWLISTED_OVERRIDE}` +
  "&utm_source=kbeauty_ai_camera" +
  "&utm_medium=commerce_link" +
  "&utm_campaign=skin_scan_recommendation" +
  `&utm_content=report_product_${SWITCH_ON_SKU}_oliveyoung`;

// The three sentences `CommerceDisclosure` has, as message ids; `tIn` gives the English.
const AFFILIATE = "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.";
/** Right with the switch off. With it on, over a shop, it is the false statement. */
const NO_COMMISSION = "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.";
const WEB_SEARCH = "웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.";

const sentences = async (page: Page, lang: Lang) => ({
  affiliate: await page.getByText(tIn(lang, AFFILIATE), { exact: true }).count(),
  noCommission: await page.getByText(tIn(lang, NO_COMMISSION), { exact: true }).count(),
  webSearch: await page.getByText(tIn(lang, WEB_SEARCH), { exact: true }).count(),
});

async function openReport(page: Page, lang: Lang) {
  await page.addInitScript(([l, s]) => {
    try {
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", s as string);
    } catch {}
  }, [lang, JSON.stringify(SURVEY)] as const);
  await page.goto("/report");
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  // `/report` opens on the type; the product cards that carry the shop links and the
  // disclosure are behind the second of its three tabs.
  await openReportTab(page, 1);
  await expect(page.getByTestId("product-card")).toHaveCount(3);
}

/** Merchant and the line directly above it, for every shop link on /report. */
const reportLinks = (page: Page) =>
  page.locator('a[href^="/api/out"]').evaluateAll((links) =>
    links.map((link) => ({
      merchant: new URL((link as HTMLAnchorElement).href).searchParams.get("merchant"),
      above: link.previousElementSibling?.textContent ?? null,
    })),
  );

/**
 * `/care` opens merchant links with `window.open`, so the href is never an attribute in
 * the DOM. Recording the argument instead of opening it is also what keeps the merchant
 * off the network: a real `window.open` on this URL would follow the redirect.
 */
async function openCare(page: Page, lang: Lang) {
  await page.addInitScript(([l, s]) => {
    try {
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", s as string);
    } catch {}
    const opened: string[] = [];
    (window as unknown as { __aruOpened: string[] }).__aruOpened = opened;
    window.open = ((url?: string | URL) => {
      opened.push(String(url));
      return null;
    }) as typeof window.open;
  }, [lang, JSON.stringify(SURVEY)] as const);
  await page.goto("/care");
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator('[id^="care-merchants-"]')).toHaveCount(3);
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as { __aruOpened: string[] }).__aruOpened);
const panelFor = (page: Page, sku: string) => page.locator(`#care-merchants-${sku}`);

/** Shut, a panel shows the first shop only; the toggle under it adds the other three. */
async function showAllShops(page: Page, sku: string) {
  await expect(panelFor(page, sku).locator("button")).toHaveCount(1);
  await page.locator(`button[aria-controls="care-merchants-${sku}"]`).click();
  await expect(panelFor(page, sku).locator("button")).toHaveCount(4);
}

/** The sentence over each group of shops in a panel, with the number of shops under it. */
const groupsIn = (page: Page, sku: string) =>
  panelFor(page, sku).evaluate((panel) =>
    Array.from(panel.children).map((group) => ({
      first: group.firstElementChild?.textContent ?? null,
      sentences: group.querySelectorAll(":scope > p").length,
      shops: group.querySelectorAll("button").length,
    })),
  );

test("the overridden pair's link on /report redirects to the affiliate URL with /api/out's UTM parameters", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await openReport(page, "ko");

  // The href the product renders, not one this spec composes: if the picks stopped
  // carrying tn1, or the placement changed, this locator finds nothing.
  const link = page.locator(`a[href="${REPORT_HREF}"]`);
  await expect(link).toHaveCount(1);

  const response = await request.get(REPORT_HREF, { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  const location = response.headers().location;
  console.log(`[switch-on] ${REPORT_HREF} -> ${response.status()} ${location}`);
  expect(location).toBe(EXPECTED_AFFILIATE_LOCATION);
});

// 쿠팡 is third in Korean and fourth in English, where the web search comes before all three
// shops. Pressed by its place, and the recorded href is what says that the place is right.
for (const { lang, place } of [{ lang: "ko", place: 2 }, { lang: "en", place: 3 }] as const) {
  test(`the non-allowlisted override is ignored: the pair still redirects to the default search URL, in ${lang}`, async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await openCare(page, lang);
    await showAllShops(page, SWITCH_ON_SKU);
    await panelFor(page, SWITCH_ON_SKU).locator("button").nth(place).click();
    const href = careHref(lang, "coupang");
    expect(await opened(page)).toEqual([href]);

    const response = await request.get(href, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    const location = response.headers().location || "";
    console.log(`[switch-on] ${href} -> ${response.status()} ${location}`);
    const target = new URL(location);
    expect(location).not.toContain(BLOCKED_OVERRIDE);
    expect(target.hostname).toBe("www.coupang.com");
    expect(target.pathname).toBe("/np/search");
    expect(target.searchParams.get("utm_content")).toBe(`care_${lang}_${SWITCH_ON_SKU}_coupang`);
  });
}

test("the web search an English reader is sent to first goes to the search and to no affiliate URL", async ({ page, request }) => {
  test.setTimeout(120_000);
  await openCare(page, "en");
  await panelFor(page, SWITCH_ON_SKU).locator("button").click();
  const href = careHref("en", "global-search");
  expect(await opened(page)).toEqual([href]);

  const response = await request.get(href, { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  const location = response.headers().location || "";
  console.log(`[switch-on] ${href} -> ${response.status()} ${location}`);
  // What makes its own sentence true: no override exists for it, so nobody pays for it.
  expect(new URL(location).hostname).toBe("www.google.com");
  expect(new URL(location).pathname).toBe("/search");
});

test("the ignored override is named in the server's log", async ({ request }) => {
  test.setTimeout(120_000);
  // `warnOnce` fires on the first override resolution per distinct env value, which is
  // the first out-click after a deploy — so make one here rather than relying on the
  // order of the tests above.
  const response = await request.get(REPORT_HREF, { maxRedirects: 0 });
  expect(response.status()).toBe(302);

  const logPath = path.resolve(process.cwd(), SWITCH_ON_SERVER_LOG);
  // The server writes through a pipe; poll rather than read once.
  await expect
    .poll(() => {
      try {
        return readFileSync(logPath, "utf8");
      } catch {
        return "";
      }
    }, { timeout: 15_000 })
    .toContain(`[commerce] override for ${SWITCH_ON_SKU}/coupang ignored:`);

  const log = readFileSync(logPath, "utf8");
  const line = log.split("\n").find((entry) => entry.includes("[commerce] override for")) || "";
  console.log(`[switch-on] server log: ${line.trim()}`);
  expect(line).toContain(BLOCKED_OVERRIDE);
  expect(line).toContain("The link is still a search URL.");
  // The accepted override must never be reported as rejected.
  expect(log).not.toContain(`override for ${SWITCH_ON_SKU}/oliveyoung ignored`);
});

test("in Korean every shop link on /report has the affiliate sentence directly above it", async ({ page }) => {
  test.setTimeout(120_000);
  await openReport(page, "ko");
  await expect(page.locator(`a[href="${REPORT_HREF}"]`)).toHaveCount(1);
  const found = await reportLinks(page);
  console.log(`[switch-on] /report ko: ${JSON.stringify(await sentences(page, "ko"))}`);
  expect(found).toEqual(Array(3).fill({ merchant: "oliveyoung", above: AFFILIATE }));
  await expect(page.getByText(AFFILIATE, { exact: true }).first()).toBeVisible();
  // The claim is about every instance and not the first one a locator happens to find: a
  // page carrying both sentences at once is the state the disclosure exists to prevent.
  expect(await sentences(page, "ko")).toEqual({ affiliate: 3, noCommission: 0, webSearch: 0 });
});

test("in English /report links the web search only, and says it earns nothing", async ({ page }) => {
  test.setTimeout(120_000);
  await openReport(page, "en");
  const found = await reportLinks(page);
  console.log(`[switch-on] /report en: ${JSON.stringify(await sentences(page, "en"))}`);
  expect(found).toEqual(Array(3).fill({ merchant: "global-search", above: tIn("en", WEB_SEARCH) }));
  // A commission nobody pays is a false statement too.
  expect(await sentences(page, "en")).toEqual({ affiliate: 0, noCommission: 0, webSearch: 3 });
});

test("in Korean /care says affiliate over the shops at once, and not over the web search", async ({ page }) => {
  test.setTimeout(120_000);
  await openCare(page, "ko");
  console.log(`[switch-on] /care ko, shut: ${JSON.stringify(await sentences(page, "ko"))}`);
  expect(await sentences(page, "ko")).toEqual({ affiliate: 3, noCommission: 0, webSearch: 0 });
  expect(await groupsIn(page, SWITCH_ON_SKU)).toEqual([{ first: AFFILIATE, sentences: 1, shops: 1 }]);

  await showAllShops(page, SWITCH_ON_SKU);
  expect(await groupsIn(page, SWITCH_ON_SKU)).toEqual([
    { first: AFFILIATE, sentences: 1, shops: 3 },
    { first: WEB_SEARCH, sentences: 1, shops: 1 },
  ]);
  expect(await sentences(page, "ko")).toEqual({ affiliate: 3, noCommission: 0, webSearch: 1 });
});

test("in English the affiliate sentence arrives on /care with the shops it is about", async ({ page }) => {
  test.setTimeout(120_000);
  await openCare(page, "en");
  console.log(`[switch-on] /care en, shut: ${JSON.stringify(await sentences(page, "en"))}`);
  expect(await sentences(page, "en")).toEqual({ affiliate: 0, noCommission: 0, webSearch: 3 });

  await showAllShops(page, SWITCH_ON_SKU);
  console.log(`[switch-on] /care en, open: ${JSON.stringify(await sentences(page, "en"))}`);
  expect(await groupsIn(page, SWITCH_ON_SKU)).toEqual([
    { first: tIn("en", WEB_SEARCH), sentences: 1, shops: 1 },
    { first: tIn("en", AFFILIATE), sentences: 1, shops: 3 },
  ]);
  await expect(panelFor(page, SWITCH_ON_SKU).getByText(tIn("en", AFFILIATE), { exact: true })).toBeVisible();
  expect(await sentences(page, "en")).toEqual({ affiliate: 1, noCommission: 0, webSearch: 3 });
});
