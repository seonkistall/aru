import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

/**
 * "Delete everything" with a second ARU window in view beside it. That window loads itself
 * again to take the deleted result off the screen, and the page view it recorded on the way
 * put a new visitor id and a usage record on the device about 0.1 s after it had been
 * cleared. Nobody had opened anything. Pressing something there is a visit again.
 *
 * /report goes on to /survey by itself once the result is gone, and /survey keeps a draft of
 * no answers yet. That draft and the time it began say nothing about anyone and may stay.
 */

const NO_ANSWERS = ["aru_device_start_v1", "aru_survey_draft_v1", "aru_tab_start_v1"];
const ours = (page: Page) =>
  page.evaluate(() => [localStorage, sessionStorage].flatMap((area) => Object.keys(area)).filter((key) => /^(aru|gyeol)[._]/.test(key)).sort());

for (const path of ["/", "/survey", "/report", "/care", "/log", "/scan"]) {
  test(`a second window on ${path} is not a visit after everything is deleted`, async ({ context, page }) => {
    const second = await context.newPage();
    await second.goto(path);
    await page.goto("/privacy");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      localStorage.setItem("aru_device_start_v1", String(Date.now()));
      localStorage.setItem("aru_funnel_visitor_v1", "before");
    });

    const reloaded = second.waitForEvent("load");
    await page.getByRole("button", { name: tIn("en", "이 기기의 ARU 데이터 모두 지우기"), exact: true }).click();
    await page.getByRole("button", { name: tIn("en", "모두 지우기"), exact: true }).click();
    await reloaded;
    await second.waitForLoadState("networkidle");
    expect(await ours(second)).toEqual(path === "/survey" || path === "/report" ? NO_ANSWERS : []);

    // The visitor's own next step counts, or this window would never be counted again.
    await second.getByRole("link", { name: tIn("en", "아루 홈"), exact: true }).click();
    if (path === "/") await second.reload();
    await expect.poll(() => ours(second)).toContain("aru_funnel_visitor_v1");
  });
}
