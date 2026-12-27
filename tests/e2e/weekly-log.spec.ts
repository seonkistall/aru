import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { TEXTURE_COPY } from "@/lib/texture-copy";

/**
 * /log: three taps a week, kept on this device. It is the only reason the product gives
 * someone to open it again, so the path is driven end to end and nothing on it may leave
 * the browser.
 *
 * A product started from a result (`gyeol_purchases`) stands on the same shelf as one typed
 * in here (`aru_shelf_v1`), and /checkin asks about it. So taking it off the shelf, or
 * deleting the weekly log on /privacy, has to reach that store too: a product someone
 * deleted must not be asked about two weeks later.
 */
const DAY = 86_400_000;
const en = (key: string, vars?: Record<string, string | number>) => tIn("en", key, vars);
const SURVEY = { type: "지성", concerns: [], category: "토너", budget: 999999, avoid: [], feel: { bare: 3, noon: 2, react: 0 } };

const CREAM = { sku_id: "cr3", name: "레드 블레미쉬 수분 크림" };
const SERUM = { sku_id: "sr1", name: "어성초 77 B3 징크 세럼" };
const use = (id: string, product: typeof CREAM, daysAgo: number) => ({ id, ...product, confirmedUse: true, ts: Date.now() - daysAgo * DAY });

async function seed(page: Page, { lang = "en", log = [] as object[], result = true, uses = [] as object[], shelf = [] as object[], checkins = [] as object[] } = {}) {
  await page.addInitScript(
    ([survey, l, rows, hasResult, started, typed, answers]) => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("aru.lang", l as string);
      if (hasResult) localStorage.setItem("aru_last_result", JSON.stringify({ survey, scan: null, reads: null, ts: Date.now() }));
      if ((rows as object[]).length) localStorage.setItem("aru_skin_log_v1", JSON.stringify(rows));
      if ((started as object[]).length) localStorage.setItem("gyeol_purchases", JSON.stringify(started));
      if ((typed as object[]).length) localStorage.setItem("aru_shelf_v1", JSON.stringify(typed));
      if ((answers as object[]).length) localStorage.setItem("gyeol_checkins", JSON.stringify(answers));
    },
    [SURVEY, lang, log, result, uses, shelf, checkins] as const,
  );
}

const group = (page: Page, i: number) => page.locator("main").getByRole("group").nth(i).getByRole("button");
const row = (weeksAgo: number, over: object = {}) => ({ base: "dew", shine: 1, thirst: 1, quick: 1, ts: Date.now() - weeksAgo * 7 * DAY, ...over });

/** What the usage records on this device say about saving the log. */
const savedWeeks = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem("aru_funnel_events_v1") ?? "[]") as { kind: string; props?: object }[]).filter((event) => event.kind === "log_saved").map((event) => event.props));

test("three taps save the week, name it, move focus to it and send nothing", async ({ page }) => {
  const posted: string[] = [];
  page.on("request", (request) => request.method() !== "GET" && posted.push(request.url()));
  await seed(page);
  await page.goto("/log");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en("이번 주 피부, 어땠어요?"));

  await group(page, 0).nth(1).click();
  await group(page, 1).nth(1).click();
  await expect(page.getByTestId("week-result")).toHaveCount(0);
  await group(page, 2).nth(2).click();

  // Usual shine, usual tightness, more reactive than usual: the dew type's quick neighbour.
  await expect(page.getByTestId("week-result").getByRole("heading", { level: 1 })).toHaveText(en(TEXTURE_COPY.foam.name));
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("aru_skin_log_v1") ?? "[]"));
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ base: "dew", shine: 1, thirst: 1, quick: 2 });

  // The same week again replaces the row.
  await page.getByRole("button", { name: en("이번 주 기록 고치기") }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  for (const i of [0, 1, 2]) await group(page, i).nth(1).click();
  await expect(page.getByTestId("week-result").getByRole("heading", { level: 1 })).toHaveText(en(TEXTURE_COPY.dew.name));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("aru_skin_log_v1") ?? "[]").length)).toBe(1);
  // Correcting the week is not another week logged.
  expect(await savedWeeks(page)).toEqual([{ week: 1 }]);
  expect(posted).toEqual([]);
});

test("a log saved three weeks after the first one is counted as week 4, with none in between", async ({ page }) => {
  await seed(page, { log: [row(3)] });
  await page.goto("/log");
  for (const i of [0, 1, 2]) await group(page, i).nth(1).click();
  await expect(page.getByTestId("week-result")).toBeVisible();
  expect(await savedWeeks(page)).toEqual([{ week: 4 }]);
});

test("a log made while the device's clock was two weeks ahead does not make this week the minus first", async ({ page }) => {
  await seed(page, { log: [row(-2)] });
  await page.goto("/log");
  for (const i of [0, 1, 2]) await group(page, i).nth(1).click();
  await expect(page.getByTestId("week-result")).toBeVisible();
  expect(await savedWeeks(page)).toEqual([{ week: 1 }]);
});

test("a half-given answer survives a language switch", async ({ page }) => {
  await seed(page);
  await page.goto("/log");
  await group(page, 0).nth(2).click();
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("option", { name: "한국어" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(tIn("ko", "이번 주 피부, 어땠어요?"));
  await expect(group(page, 0).nth(2)).toHaveAttribute("aria-pressed", "true");
});

test("answers left half given over Sunday midnight are not this week's", async ({ page }) => {
  // The page stays on screen, so nothing tells it that a new week began.
  await page.clock.setFixedTime(new Date(2026, 11, 20, 23, 50));
  await seed(page);
  await page.goto("/log");
  await group(page, 0).nth(2).click();
  await group(page, 1).nth(2).click();
  await page.clock.setFixedTime(new Date(2026, 11, 21, 8, 50));
  await group(page, 2).nth(1).click();
  await expect(group(page, 0).nth(2)).toHaveAttribute("aria-pressed", "false");
  await expect(group(page, 2).nth(1)).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("aru_skin_log_v1"))).toBeNull();
});

test("home and the log name the same texture, a photo taken in this tab included", async ({ page }) => {
  await seed(page, { log: [row(0, { base: "cream" })] });
  await page.goto("/log");
  // A reading that moves the type, not opened on /report yet.
  await page.evaluate((survey) => {
    sessionStorage.setItem("gyeol_survey", JSON.stringify({ ...survey, feel: { bare: 1, noon: 1, react: 0 } }));
    sessionStorage.setItem("gyeol_scan", JSON.stringify({ oil: 2, redness: 0, pores: 0, confidence: 0.9 }));
  }, SURVEY);
  await page.reload();
  const onLog = await page.getByTestId("week-result").getByRole("heading", { level: 1 }).innerText();
  await page.locator('nav.tabbar a[href="/"]').click();
  await expect(page.getByTestId("return-banner").getByRole("heading", { level: 1 })).toHaveText(onLog);
});

test("someone without a result is sent to the test instead of being asked to compare with nothing", async ({ page }) => {
  await seed(page, { result: false });
  await page.goto("/log");
  await expect(page.locator("main a.btn-ink")).toHaveAttribute("href", "/survey");
  await expect(page.locator("main").getByRole("group")).toHaveCount(0);
});

test("a product on the shelf shows the weeks either side of the day it was started", async ({ page }) => {
  await seed(page, { log: [row(5, { shine: 2 }), row(4, { shine: 2 }), row(2), row(1), row(0)] });
  await page.goto("/log");
  await expect(page.getByTestId("week-chart")).toBeVisible();

  await page.getByRole("textbox", { name: en("제품 이름") }).fill("Green tea serum");
  const started = new Date(Date.now() - 3 * 7 * DAY);
  const iso = `${started.getFullYear()}-${String(started.getMonth() + 1).padStart(2, "0")}-${String(started.getDate()).padStart(2, "0")}`;
  await page.locator('input[type="date"]').fill(iso);
  await page.locator('form button[type="submit"]').click();

  const item = page.getByTestId("shelf-item").filter({ hasText: "Green tea serum" });
  await expect(item.getByTestId("before-after").locator("tbody tr").first().locator("td")).toHaveText([/2/, /0/]);
  await item.getByRole("button").click();
  await expect(page.getByTestId("shelf-item")).toHaveCount(0);
});

test("the weekly reminder is a calendar file made on the device", async ({ page }) => {
  await seed(page, { log: [row(0)] });
  await page.goto("/log");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: en("캘린더에 추가하기") }).click()]);
  expect(download.suggestedFilename()).toBe("aru-weekly.ics");
});

test.describe("inside an app's own browser", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36;KAKAOTALK 2511500" });

  // KakaoTalk's drops the file without a word, and the link in it would open another browser,
  // which does not hold this log. Found by the cycle 129 investigation.
  test("the reminder is not a file: the log says where it is kept", async ({ page }) => {
    await seed(page, { log: [row(0)] });
    await page.goto("/log");
    await expect(page.getByText(en("지금은 앱 안에서 열린 브라우저예요. 다른 브라우저에서는 이 기록이 보이지 않으니, 다음 주에도 같은 앱에서 이 페이지를 열어 주세요."))).toBeVisible();
    await expect(page.getByRole("button", { name: en("캘린더에 추가하기") })).toHaveCount(0);
  });

  test("a refused camera is not blamed on an address bar that is not there", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("aru.lang", "en");
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("refused", "NotAllowedError");
      };
    });
    await page.goto("/scan");
    await page.getByRole("button", { name: en("카메라로 살펴보기") }).click();
    await expect(page.getByText(en("Safari나 Chrome에서 열면 촬영할 수 있어요. 사진 없이 질문에만 답해도 결과를 볼 수 있어요."))).toBeVisible();
    await expect(page.getByText(en("주소창이나 기기 설정에서 이 사이트의 카메라를 허용한 뒤 다시 시도해 주세요."))).toHaveCount(0);
  });
});

test("a started product deleted from the shelf is gone from /checkin too", async ({ page }) => {
  // The cream was started twice, as pressing the button again on /report does: the older
  // start must not come back once the newer one is gone.
  await seed(page, { uses: [use("a", CREAM, 40), use("b", SERUM, 20), use("c", CREAM, 15)] });
  await page.goto("/checkin");
  await expect(page.getByRole("article")).toHaveCount(2);

  // Through the tab bar and the shelf's own link, the way a visitor moves between the two.
  await page.locator("nav.tabbar").getByRole("link", { name: en("기록"), exact: true }).click();
  await page.waitForURL("**/log");
  const items = page.getByTestId("shelf-item");
  const toCheckin = page.locator('main a[href="/checkin"]');
  await expect(items).toHaveCount(2);
  await expect(toCheckin).toBeVisible();

  await items.getByRole("button", { name: en("{name} 지우기", { name: en(CREAM.name) }), exact: true }).click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(en(SERUM.name));
  // The pressed button went with its row, so focus moves to the shelf's heading.
  await expect(page.getByRole("heading", { level: 2, name: en("내 화장대") })).toBeFocused();

  await toCheckin.click();
  await page.waitForURL("**/checkin");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText(en(SERUM.name));

  // And with the last one gone there is nothing left to ask about, on either screen, now
  // or after a reload.
  await page.goBack();
  await page.waitForURL("**/log");
  await items.getByRole("button", { name: en("{name} 지우기", { name: en(SERUM.name) }), exact: true }).click();
  await expect(items).toHaveCount(0);
  await expect(toCheckin).toHaveCount(0);
  await page.goto("/checkin");
  await expect(page.getByRole("heading", { level: 2, name: en("아직 기록된 사용 제품이 없어요") })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("the weekly-log delete on /privacy takes the half-given answers too", async ({ page }) => {
  await seed(page, { log: [row(1)] });
  await page.goto("/log");
  await group(page, 0).nth(2).click();
  await page.evaluate(() => (window as unknown as { next: { router: { push: (to: string) => void } } }).next.router.push("/privacy"));
  await page.getByRole("button", { name: en("주간 기록과 화장대 지우기") }).click();
  await page.goBack();
  await expect(group(page, 0).nth(2)).toHaveAttribute("aria-pressed", "false");
});

test("a check-in left open from the second week to the fourth asks again from nothing", async ({ page }) => {
  await seed(page, { uses: [use("u1", CREAM, 15)] });
  await page.goto("/checkin");
  const chips = page.locator("article").getByRole("button", { pressed: false });
  await expect(chips.first()).toBeVisible();
  for (const i of [0, 1, 2]) await page.locator("article").getByRole("group").nth(i).getByRole("button").first().click();
  await page.locator("article button.btn-ink").click();
  await expect(page.getByText(en("남겨주신 피드백을 저장했어요."))).toBeVisible();
  await page.clock.setFixedTime(Date.now() + 14 * DAY);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("article").getByRole("group").first()).toBeVisible();
  await expect(page.locator("article").getByRole("button", { pressed: true })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gyeol_checkins") ?? "[]").length)).toBe(1);
});

test("the weekly-log delete on /privacy clears the log, the shelf and the started products, and says so", async ({ page }) => {
  await seed(page, {
    log: [row(2), row(1), row(0)],
    shelf: [{ id: "own-1", name: "Green tea serum", ts: Date.now() - 10 * DAY }],
    uses: [use("a", CREAM, 40), use("b", SERUM, 20), use("c", CREAM, 15)],
    checkins: [{ id: "c1", sku_id: CREAM.sku_id, week: 2, satisfaction: 1, trouble: true, repurchase: false, ts: Date.now() - DAY }],
  });
  await page.goto("/privacy");
  const count = (weeks: number, items: number, checkins: number) =>
    page.getByText(en("저장된 주간 기록은 {weeks}주, 화장대에 있는 제품은 {items}개, 체크인 답변은 {checkins}개예요.", { weeks, items, checkins }), { exact: true });
  const remove = page.getByRole("button", { name: en("주간 기록과 화장대 지우기"), exact: true });
  // What /log would show: three weeks, and three products, the one started twice once.
  await expect(count(3, 3, 1)).toBeVisible();

  await remove.click();
  await expect(count(0, 0, 0)).toBeVisible();
  await expect(remove).toBeDisabled();
  // The counts are plain text, so a screen reader is told in a line of its own.
  const said = remove.locator("xpath=following-sibling::*[1]");
  await expect(said).toHaveRole("status");
  await expect(said).toHaveText(en("지웠어요."));
  // Only what the button names. The result itself is a different kind of data.
  const left = await page.evaluate(() => Object.fromEntries(["aru_skin_log_v1", "aru_shelf_v1", "gyeol_purchases", "gyeol_checkins", "aru_last_result"].map((key) => [key, localStorage.getItem(key) !== null])));
  expect(left).toEqual({ aru_skin_log_v1: false, aru_shelf_v1: false, gyeol_purchases: false, gyeol_checkins: false, aru_last_result: true });

  await page.goto("/log");
  await expect(page.locator("main").getByRole("group")).toHaveCount(3);
  await expect(page.getByTestId("week-chart")).toHaveCount(0);
  await expect(page.getByTestId("shelf-item")).toHaveCount(0);
  await page.goto("/checkin");
  await expect(page.getByRole("heading", { level: 2, name: en("아직 기록된 사용 제품이 없어요") })).toBeVisible();
});

test("/privacy left open takes back \"everything is deleted\" once another tab saves, focus kept and page still", async ({ page, context }) => {
  await seed(page);
  await page.goto("/privacy");
  await page.getByRole("button", { name: en("이 기기의 ARU 데이터 모두 지우기") }).click();
  await page.getByRole("button", { name: en("모두 지우기"), exact: true }).click();
  await expect(page.getByText(en("이 기기에 저장된 ARU 데이터를 모두 지웠어요."))).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  const other = await context.newPage();
  await other.goto("/log");
  await other.evaluate((week) => localStorage.setItem("aru_skin_log_v1", JSON.stringify([week])), row(0));
  await other.close();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: en("이 기기의 ARU 데이터 모두 지우기") })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
