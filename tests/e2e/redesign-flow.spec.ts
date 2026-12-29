import { expect, test, type Page } from "@playwright/test";
import { expectQuizStep, finishQuiz, openReportTab } from "./support/quiz";
import { fontsReady } from "./support/fonts";

/**
 * Paths through the redesigned screens that a review of the finished build found broken:
 * every test here failed on the build it reviewed.
 */
const DAY = 86_400_000;
const SURVEY = { type: "복합성", concerns: ["트러블"], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };
const LOG = "aru_skin_log_v1";
const PRODUCT = { sku_id: "sr1", name: "세럼", confirmedUse: true };

type Seed = { lang?: string; session?: Record<string, unknown>; local?: Record<string, unknown> };

/** A visitor with a result. Runs once per tab, so what a test does afterwards stays. */
async function seed(page: Page, { lang = "ko", session = {}, local = {} }: Seed = {}) {
  await page.addInitScript(
    ([l, s, d]) => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("aru.lang", l as string);
      const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
      for (const [key, value] of Object.entries(s as object)) sessionStorage.setItem(key, text(value));
      for (const [key, value] of Object.entries(d as object)) localStorage.setItem(key, text(value));
    },
    [lang, { gyeol_survey: SURVEY, ...session }, { aru_last_result: { survey: SURVEY, scan: null, reads: null, ts: 1 }, ...local }] as const,
  );
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const bar = (page: Page, href: string) => page.locator(`nav.tabbar a[href="${href}"]`);

test.describe("links to a section of the same page", () => {
  test("the friend comparison: one Back from the next screen shows the report", async ({ page }) => {
    await seed(page, { session: { aru_friend_type_v1: "cotton" } });
    await page.goto("/report");
    const type = "젤리";
    await expect(heading(page)).toHaveText(type);
    await page.locator('a[href="#together"]').click();
    await expect(page.getByTestId("shared-shelf")).toBeInViewport();
    await expect(page.getByTestId("shared-shelf").getByRole("heading")).toBeFocused();
    await page.locator('a[href="/studio"]').click();
    await page.waitForURL("**/studio");
    await page.goBack();
    await expect(page).toHaveURL(/\/report$/);
    await expect(heading(page)).toHaveText(type);
  });

  test("the consultation links on /care", async ({ page }) => {
    await seed(page);
    await page.goto("/care");
    const title = "젤리 피부에 맞춘 제품";
    await expect(heading(page)).toHaveText(title);
    await page.locator('a[href="#care-clinic"]').click();
    await expect(page.locator("#care-clinic h2")).toBeInViewport();
    await bar(page, "/log").click();
    await page.waitForURL("**/log");
    await page.goBack();
    await expect(heading(page)).toHaveText(title);
  });

  test("the three summary links on /privacy", async ({ page }) => {
    await seed(page);
    await page.goto("/privacy");
    await expect(heading(page)).toHaveText("사진과 데이터는 이렇게 사용해요");
    for (const id of ["device", "chosen", "delete"]) {
      await page.locator(`a[href="#${id}"]`).click();
      await expect(page.locator(`#${id} h2`).first()).toBeFocused();
    }
    await page.locator("a.wordmark").click();
    await expect(page.getByTestId("return-banner")).toBeVisible();
    await page.goBack();
    await expect(heading(page)).toHaveText("사진과 데이터는 이렇게 사용해요");
  });
});

test.describe("/report", () => {
  test("the bar's own link leaves the products for the type, and one Back then leaves the page", async ({ page }) => {
    await seed(page);
    await page.goto("/privacy");
    await page.goto("/report");
    await openReportTab(page, 1);
    await bar(page, "/report").click();
    await expect(page.getByTestId("type-reveal")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test("Back puts focus on the heading of the step it shows", async ({ page }) => {
    await seed(page);
    await page.goto("/report");
    await openReportTab(page, 1);
    await page.goBack();
    await expect(page.getByTestId("type-reveal")).toBeVisible();
    await expect(heading(page)).toBeFocused();
  });

  for (const [lang, ahead] of [["en", "ArrowRight"], ["ar", "ArrowLeft"]] as const) {
    test(`the tab row answers to the arrow keys (${lang})`, async ({ page }) => {
      await seed(page, { lang });
      await page.goto("/report");
      const tabs = page.getByRole("tab");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await tabs.nth(0).focus();
      await page.keyboard.press(ahead);
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(tabs.nth(1)).toBeFocused();
    });
  }

  test("two quick taps on share open one sheet, copy nothing and count once", async ({ page }) => {
    await seed(page);
    await page.addInitScript(() => {
      const w = window as unknown as { copied: number };
      w.copied = 0;
      let open = false;
      Object.defineProperty(navigator, "share", {
        value: () => {
          if (open) return Promise.reject(new DOMException("busy", "InvalidStateError"));
          open = true;
          return new Promise<void>((done) => setTimeout(done, 1200));
        },
      });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => void (w.copied += 1) } });
    });
    await page.goto("/report");
    await page.getByTestId("type-reveal").locator("button.btn-ink").dblclick({ delay: 60 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { copied: number }).copied)).toBe(0);
    const shares = await page.evaluate(() => Object.values(localStorage).join("").split('"share_clicked"').length - 1);
    expect(shares).toBe(1);
  });

  test("the products say what the photo had to do with them", async ({ page }) => {
    await seed(page, { session: { gyeol_scan: { oil: 1, redness: 2, pores: 0, confidence: 0.8, retakeRecommended: false, source: "roi-calibrated", ts: Date.now() } } });
    await page.goto("/report");
    await openReportTab(page, 1);
    const strip = page.getByTestId("photo-strip");
    // Oil was only slight, and the picks do not go by that.
    await expect(strip).toContainText("양볼 · 붉은기");
    await expect(strip).not.toContainText("유분");
    for (const card of await page.getByTestId("product-card").all()) {
      const matched = (await card.innerText()).includes("카메라에서 본 붉은기");
      await expect(card.getByTestId("seen-in-photo")).toHaveCount(matched ? 1 : 0);
    }
    await expect(page.getByTestId("seen-in-photo").first()).toBeVisible();
  });

  test("without a photo the products come first and the way to add one after them", async ({ page }) => {
    await seed(page);
    await page.goto("/report");
    await openReportTab(page, 1);
    await expect(page.getByTestId("seen-in-photo")).toHaveCount(0);
    const strip = page.getByTestId("photo-strip");
    await expect(strip.getByRole("link")).toHaveAttribute("href", "/scan");
    const last = (await page.getByTestId("product-card").last().boundingBox())!;
    expect((await strip.boundingBox())!.y).toBeGreaterThanOrEqual(last.y + last.height);
  });

  test("a product already started says so, and pressing it does not move the start", async ({ page }) => {
    await seed(page);
    await page.goto("/report");
    await openReportTab(page, 1);
    const start = page.getByTestId("product-card").first().getByRole("button");
    await expect(start).toHaveText("이 제품 사용 시작하기");
    await start.click();
    await expect(start).toHaveText("사용 시작일을 기록했어요.");
    await expect(start).toBeFocused();
    const uses = () => page.evaluate(() => localStorage.getItem("gyeol_purchases"));
    const saved = await uses();
    await page.reload();
    await expect(start).toHaveText("사용 시작일을 기록했어요.");
    await start.click({ force: true });
    expect(await uses()).toBe(saved);
  });

  test("shiny but tight underneath is not described as comfortable", async ({ page }) => {
    await seed(page, { session: { gyeol_survey: { ...SURVEY, concerns: [], feel: { bare: 2, noon: 3, react: 0 } } } });
    await page.goto("/report");
    await expect(heading(page)).toHaveText("수분젤");
  });
});

test.describe("/log", () => {
  const sunday = new Date("2026-12-27T23:50:00+09:00").getTime();
  test.use({ timezoneId: "Asia/Seoul" });

  const answerAll = async (page: Page) => {
    const groups = page.locator("main").getByRole("group");
    await expect(groups).toHaveCount(3);
    for (const group of await groups.all()) await group.getByRole("button").first().click();
  };

  test("a tab left open into the next week asks about the new week and keeps the answer", async ({ page }) => {
    await page.clock.install({ time: sunday });
    await seed(page, { local: { [LOG]: [{ ts: sunday - 4 * DAY, base: "watergel", shine: 1, thirst: 1, quick: 1 }] } });
    await page.goto("/log");
    await expect(page.getByTestId("week-result")).toBeVisible();

    await page.clock.setSystemTime(sunday + DAY);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByTestId("week-result")).toHaveCount(0);
    await expect(page.locator('input[type="date"]')).toHaveValue("2026-12-28");

    await answerAll(page);
    await expect(page.getByTestId("week-result")).toBeVisible();
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).length, LOG)).toBe(2);
  });

  test("an answer given after midnight on Monday shows as saved", async ({ page }) => {
    await page.clock.install({ time: sunday });
    await seed(page);
    await page.goto("/log");
    await expect(page.locator("main").getByRole("group")).toHaveCount(3);
    await page.clock.setSystemTime(sunday + DAY);
    await answerAll(page);
    await expect(page.getByTestId("week-result")).toBeVisible();
  });

  test("the check-in link goes once that round is answered", async ({ page }) => {
    const ts = Date.now() - 15 * DAY;
    const answered = { id: "c1", sku_id: PRODUCT.sku_id, week: 2, satisfaction: 3, trouble: false, repurchase: true, ts: Date.now() - DAY };
    await seed(page, { local: { gyeol_purchases: [{ ...PRODUCT, id: "u1", ts }] } });
    await page.goto("/log");
    const link = page.locator('main a[href="/checkin"]');
    await expect(link).toBeVisible();
    await page.evaluate((row) => localStorage.setItem("gyeol_checkins", JSON.stringify([row])), answered);
    await page.reload();
    await expect(page.getByTestId("shelf-item")).toHaveCount(1);
    await expect(link).toHaveCount(0);
  });

  test("with storage refused, it still knows the type from the test just taken", async ({ page }) => {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException("denied", "SecurityError");
      };
      for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get: refuse });
    });
    await page.goto("/survey");
    await finishQuiz(page);
    await bar(page, "/log").click();
    await page.waitForURL("**/log");
    await expect(page.locator("main").getByRole("group")).toHaveCount(3);
  });
});

test.describe("a shared type page", () => {
  test.use({ locale: "en-US" });

  test("the link to the visitor's own language carries over to the test", async ({ page }) => {
    await page.goto("/t/ko/balm?via=friend");
    await page.locator('main a[href^="/t/en/balm"]').click();
    await page.waitForURL("**/t/en/balm?via=friend");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator('main a[href^="/t/ko/"]')).toHaveCount(0);
    await page.locator("main a.btn-ink").first().click();
    await page.waitForURL("**/survey");
    await expectQuizStep(page, 1);
    await expect(heading(page)).toHaveText(/after washing/);
  });

  // Back from a shop is a full page load where an app opens the shop in the same window.
  // It turned a Korean visit English on an English phone. Found by the cycle 129 investigation.
  test("the page's language outlives a full page load in this tab, and only in this tab", async ({ page, context }) => {
    await page.goto("/t/ko/balm");
    await page.locator("main a.btn-ink").first().click();
    await page.waitForURL("**/survey");
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    await page.reload();
    await expect(heading(page)).toHaveText(/세안하고/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    expect(await page.evaluate(() => localStorage.getItem("aru.lang"))).toBeNull();
    const other = await context.newPage();
    await other.goto("/survey");
    await expect(heading(other)).toHaveText(/after washing/);
  });

  test("the language menu keeps the comparison with the friend", async ({ page }) => {
    await seed(page);
    await page.goto("/t/ko/balm?via=friend");
    await expect(page.locator('main a[href="/report#together"]')).toBeVisible();
    await page.getByRole("button", { name: "Language" }).click();
    await page.getByRole("option", { name: "English" }).click();
    await page.waitForURL("**/t/en/balm?via=friend");
    await expect(page.locator('main a[href="/report#together"]')).toBeVisible();
  });

  test.describe("in Japanese on a slow connection", () => {
    test.use({ locale: "ja-JP" });
    test("the page neither moves nor refuses taps while the dictionary loads", async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((done) => (release = done));
      // The dictionary is the one script that holds this sentence.
      await page.route("**/_next/static/chunks/*.js", async (route) => {
        const response = await route.fetch();
        const body = await response.text();
        if (body.includes("質問は5つ。")) await held;
        await route.fulfill({ response, body });
      });
      // Nothing here waits for "load": when a picture is later than the dictionary, "load"
      // itself waits for the script held above.
      await page.goto("/t/ja/balm?via=friend", { waitUntil: "domcontentloaded" });
      const button = page.locator("main a.btn-ink").first();
      await fontsReady(page);
      const before = (await button.boundingBox())!.y;
      await page.waitForFunction(() => sessionStorage.getItem("aru_friend_type_v1") !== null);
      await page.waitForTimeout(300);
      await expect(page.locator("body")).not.toHaveAttribute("inert", "");
      expect((await button.boundingBox())!.y).toBe(before);
      await button.click();
      await expect(page).toHaveURL(/\/survey$/);
      release();
      await expect(page.locator("html")).toHaveAttribute("lang", "ja");
      await page.unrouteAll({ behavior: "wait" });
    });
  });
});

test("the saved-image note is on screen on a short phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await seed(page);
  await page.goto("/studio");
  await page.locator("main button.btn-quiet").click();
  const note = page.locator('main p[role="status"]');
  await expect(note).toHaveText(/길게 눌러/, { timeout: 20_000 });
  await expect(note).toBeInViewport({ ratio: 1 });
});

test("the fixed bar never covers the control that has focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seed(page);
  for (const [path, tab] of [["/report", 0], ["/report", 1], ["/report", 2], ["/log", null]] as const) {
    await page.goto(path);
    if (tab) await openReportTab(page, tab);
    await fontsReady(page);
    const covered = await page.evaluate(async () => {
      const out: string[] = [];
      const top = document.querySelector(".tabbar")!.getBoundingClientRect().top;
      const controls = [...document.querySelectorAll<HTMLElement>("main a[href], main button, main input, main summary")];
      window.scrollTo(0, 0);
      for (const control of controls) {
        control.focus();
        await new Promise(requestAnimationFrame);
        const box = control.getBoundingClientRect();
        if (box.height > 0 && box.top >= top - 1) out.push(control.textContent || control.tagName);
      }
      return out;
    });
    expect(covered, `${path} ${tab ?? ""}`).toEqual([]);
  }
});

test("the language list follows the arrow keys and closes when Tab leaves it", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Language" });
  await button.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option").first()).toBeFocused();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("Tab");
  await expect(page.getByRole("listbox")).toHaveCount(0);
});
