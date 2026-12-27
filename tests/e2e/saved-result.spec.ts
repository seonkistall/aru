import { expect, test, type Page } from "@playwright/test";
import { finishQuiz } from "./support/quiz";

/**
 * A result lives in two stores: the browser's, which every tab shares, and the tab's own.
 * Each test here is a way the two came apart, or a visitor lost what they were holding.
 */
const SURVEY = { type: "복합성", concerns: ["트러블"], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };

async function seed(page: Page) {
  await page.addInitScript((survey) => {
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    localStorage.setItem("aru.lang", "ko");
    if (!localStorage.getItem("__device")) {
      localStorage.setItem("__device", "1");
      localStorage.setItem("aru_last_result", JSON.stringify({ survey, scan: null, reads: null, ts: Date.now() }));
    }
  }, SURVEY);
}

async function deleteEverything(page: Page) {
  await page.goto("/privacy");
  await page.getByRole("button", { name: "이 기기의 ARU 데이터 모두 지우기" }).click();
  await page.getByRole("button", { name: "모두 지우기", exact: true }).click();
  await expect(page.getByText("이 기기에 저장된 ARU 데이터를 모두 지웠어요.")).toBeVisible();
}

test("deleting everything in one tab empties the result open in another, and it is not saved again", async ({ page, context }) => {
  await seed(page);
  await page.goto("/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();

  const other = await context.newPage();
  await deleteEverything(other);

  // /report has nothing to show without a result and sends its visitor to the test.
  await page.waitForURL("**/survey");
  expect(await page.evaluate(() => [sessionStorage.getItem("gyeol_survey"), localStorage.getItem("aru_last_result")])).toEqual([null, null]);
});

test("a browser that refuses to share and to copy shows the address to copy by hand", async ({ page }) => {
  await seed(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => false;
  });
  await page.goto("/report");
  const button = page.getByTestId("type-reveal").locator("button.btn-ink");
  await button.click();
  const note = page.getByTestId("type-reveal").getByRole("status");
  const address = note.locator("span");
  await expect(address).toHaveText(/^http.+\/t\/ko\/jelly\?via=friend$/);
  await expect(address).toBeInViewport({ ratio: 1 });
  expect(await address.evaluate((element) => getComputedStyle(element).userSelect)).toBe("all");
  await expect(button).toBeFocused();
  // It stays until something else is done: copying by hand takes longer than reading a toast.
  await page.waitForTimeout(6500);
  await expect(address).toBeVisible();
  expect(await page.evaluate(() => Object.values(localStorage).join("").includes('"share_clicked"'))).toBe(false);
});

test("the address to copy covers nothing on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seed(page);
  await page.addInitScript(() => {
    localStorage.setItem("aru.lang", "ja");
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => false;
  });
  await page.goto("/report");
  const reveal = page.getByTestId("type-reveal");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await reveal.locator("button.btn-ink").click();
  await expect(reveal.getByRole("status").locator("span")).toBeVisible();
  const [line, note] = await reveal.evaluate((element) => [element.querySelector("h1 + p")!.getBoundingClientRect().bottom, element.querySelector("[role=status]")!.getBoundingClientRect().top]);
  expect(note).toBeGreaterThanOrEqual(line);
});

test("the landing page brings its tab bar along when the test was finished in another tab", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.locator("nav.tabbar")).toHaveCount(0);
  const other = await context.newPage();
  await other.goto("/privacy");
  await other.evaluate((survey) => localStorage.setItem("aru_last_result", JSON.stringify({ survey, scan: null, reads: null, ts: Date.now() })), SURVEY);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("return-banner")).toBeVisible();
  await expect(page.locator("nav.tabbar")).toBeVisible();
});

test("a price limit that is no longer offered opens as no limit, and says so", async ({ page }) => {
  await page.addInitScript((survey) => {
    localStorage.setItem("aru.lang", "ko");
    localStorage.setItem("aru_last_result", JSON.stringify({ survey: { ...survey, budget: 39000 }, scan: null, reads: null, ts: Date.now() }));
  }, SURVEY);
  await page.goto("/report");
  await page.getByRole("tab").nth(1).click();
  const chips = page.getByRole("group", { name: "가격대" }).getByRole("button");
  expect(await chips.evaluateAll((all) => all.map((chip) => chip.getAttribute("aria-pressed")))).toEqual(["false", "false", "true"]);
  await expect(page.getByText("가격대(가격 상관없음)")).toBeVisible();
});

test("a friend's page left before its script runs still leads to the comparison", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  let hold = true;
  await page.route("**/_next/static/**/*.js", (route) => (hold ? route.abort() : route.continue()));
  await page.goto("/t/ko/dew?via=friend");
  hold = false;
  await page.locator('main a[href^="/survey"]').first().click();
  await page.waitForURL("**/survey");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_friend_type_v1"))).toBe("dew");
  expect(await page.evaluate(() => Object.values(localStorage).join("").split('"share_landed"').length - 1)).toBe(1);

  // The page still knows where it was opened from after everything is deleted and it is
  // loaded again, and must not bring the friend back.
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.removeItem("aru_funnel_events_v1");
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("aru_funnel_events_v1") ?? "")).toContain("survey_viewed");
  expect(await page.evaluate(() => sessionStorage.getItem("aru_friend_type_v1"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("aru_funnel_events_v1"))).not.toContain("share_landed");
});

test("a second friend's page left as early replaces the first friend", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await page.goto("/t/ko/milk?via=friend");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_friend_type_v1"))).toBe("milk");
  let hold = true;
  await page.route("**/_next/static/**/*.js", (route) => (hold ? route.abort() : route.continue()));
  await page.goto("/t/ko/dew?via=friend");
  hold = false;
  await page.locator('main a[href^="/survey"]').first().click();
  await page.waitForURL("**/survey");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_friend_type_v1"))).toBe("dew");
});

test("a retake counts although the saved test is dated tomorrow", async ({ page }) => {
  await page.addInitScript((survey) => {
    localStorage.setItem("aru.lang", "ko");
    if (!localStorage.getItem("aru_last_result")) localStorage.setItem("aru_last_result", JSON.stringify({ survey: { ...survey, at: Date.now() + 86_400_000 }, scan: null, reads: null, ts: Date.now() }));
  }, SURVEY);
  await page.goto("/survey");
  await finishQuiz(page, { bare: 0, noon: 0, react: 2 });
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("aru_last_result") ?? "null").survey.feel)).toEqual({ bare: 0, noon: 0, react: 2 });
});

test("deleting everything reaches a tab that has a photo and no result yet", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await page.goto("/survey");
  await page.evaluate(() => sessionStorage.setItem("gyeol_scan", JSON.stringify({ oil: 2, redness: 2, pores: 1, confidence: 0.9, ts: Date.now() })));
  await page.locator(".choice").first().click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_survey_draft_v1"))).toContain('"step":1');
  const other = await context.newPage();
  await deleteEverything(other);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("gyeol_scan")).catch(() => "")).toBeNull();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
});

test("a tab that was on another site during the deletion does not bring the result back", async ({ page, context }) => {
  await seed(page);
  await page.goto("/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  // Something kept in this tab, as every press on the report does.
  await page.getByRole("tab").nth(1).click();
  const session = () => page.evaluate(() => sessionStorage.getItem("aru_funnel_session_v1"));
  const before = await session();
  await page.goto("about:blank");
  const other = await context.newPage();
  await deleteEverything(other);
  await page.goBack();
  await page.waitForURL("**/survey");
  await expect.poll(() => page.evaluate(() => [sessionStorage.getItem("gyeol_survey"), localStorage.getItem("aru_last_result")])).toEqual([null, null]);
  // The visitor id made since is not tied to the visit before the deletion.
  await expect.poll(session).not.toBeNull();
  expect(await session()).not.toBe(before);
  expect(await page.evaluate(() => localStorage.getItem("aru_funnel_events_v1"))).not.toContain(before!);
});

test("a report left open by the version before this one is emptied too", async ({ page, context }) => {
  await page.addInitScript((survey) => {
    localStorage.setItem("aru.lang", "ko");
    if (localStorage.getItem("__device")) return;
    localStorage.setItem("__device", "1");
    sessionStorage.setItem("gyeol_survey", JSON.stringify(survey));
  }, SURVEY);
  await page.goto("/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  // That version wrote no date for the tab. This one does on the first page it opens, so the
  // date is taken away again to leave the tab as it was found.
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_tab_start_v1"))).not.toBeNull();
  await page.evaluate(() => sessionStorage.removeItem("aru_tab_start_v1"));
  await deleteEverything(await context.newPage());
  await page.waitForURL("**/survey");
  expect(await page.evaluate(() => [sessionStorage.getItem("gyeol_survey"), localStorage.getItem("aru_last_result")])).toEqual([null, null]);
});

test("a friend's page a tab came from long ago does not bring the friend back", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await page.goto("/t/ko/dew?via=friend");
  const [other] = await Promise.all([context.waitForEvent("page"), page.locator('a[href="/privacy"]').first().click({ modifiers: ["ControlOrMeta"] })]);
  await other.waitForURL("**/privacy");
  expect(await other.evaluate(() => document.referrer)).toContain("/t/ko/dew?via=friend");
  await other.locator("header a.wordmark").click();
  await other.waitForURL((url) => url.pathname === "/");
  await other.locator('main a[href="/survey"]').first().click();
  await other.waitForURL("**/survey");
  await other.locator(".choice").first().click();
  expect(await other.evaluate(() => sessionStorage.getItem("aru_friend_type_v1"))).toBeNull();
});

test("nor does one that held only a photo and a half test", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await page.goto("/survey");
  await page.locator(".choice").first().click();
  await page.evaluate(() => sessionStorage.setItem("gyeol_scan", JSON.stringify({ oil: 2, redness: 2, pores: 2, confidence: 0.9, ts: Date.now() })));
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("aru_survey_draft_v1"))).toContain('"step":1');
  await page.goto("about:blank");
  const other = await context.newPage();
  await other.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await deleteEverything(other);
  await page.goBack();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("gyeol_scan"))).toBeNull();
});

test("a retake in a new tab keeps the ingredients to avoid and the price limit", async ({ page }) => {
  await page.addInitScript((survey) => {
    localStorage.setItem("aru.lang", "ko");
    if (!localStorage.getItem("aru_last_result")) localStorage.setItem("aru_last_result", JSON.stringify({ survey: { ...survey, avoid: ["향료"], budget: 29000 }, scan: null, reads: null, ts: Date.now() - 86_400_000 }));
  }, SURVEY);
  await page.goto("/survey");
  await finishQuiz(page, { bare: 0 });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("aru_last_result") ?? "null").survey);
  await expect.poll(async () => (await saved()).feel.bare).toBe(0);
  expect(await saved()).toMatchObject({ avoid: ["향료"], budget: 29000, category: "세럼" });
});
