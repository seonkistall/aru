import { expect, test } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { finishQuiz } from "./support/quiz";

/**
 * /privacy's "delete all device data" did nothing in a browser that refuses storage.
 *
 * In Chrome with "block all cookies", reading `window.sessionStorage` itself throws a
 * SecurityError (the `access` mode of `storage-blocked-funnel.regression-45`), and the
 * survey and scan live in `lib/session-store.ts`'s in-memory Map instead. The page built
 * its argument as `{ local: window.localStorage, session: window.sessionStorage }`, so
 * the throw escaped before `clearAllDeviceData` could clear that Map: 모두 지우기 showed
 * neither success nor error, and the submitted survey stayed readable on /report for
 * the rest of the tab. Found by the cycle 114 bug hunt. The page now passes getters, so
 * the Map is cleared and the keys it cannot verify come back as the retry message.
 *
 * 2026-12 redesign: the survey is five one-question screens now, driven through
 * support/quiz.ts. /report also mirrors the answers into localStorage (`aru_last_result`)
 * and falls back to that copy, so the last step below needs both of them gone.
 */

// Serialised into the page by addInitScript; only sessionStorage is taken away.
function blockSessionStorage() {
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    get: () => {
      const error = new Error("The operation is insecure.");
      error.name = "SecurityError";
      throw error;
    },
  });
  try {
    localStorage.setItem("aru.lang", "ko");
  } catch {
    /* the language falls back to the browser's */
  }
}

test("deleting device data clears the in-memory survey when sessionStorage access throws", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(blockSessionStorage);
  await context.route("**/api/out*", (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();

  await page.goto("/survey");
  await finishQuiz(page);
  expect(await page.evaluate(() => localStorage.getItem("aru_last_result")), "the report kept no copy to clear").not.toBeNull();

  // Client-side, so the in-memory session store survives the move to /privacy.
  await page.locator("main").getByRole("link", { name: tIn("ko", "개인정보와 동의") }).click();
  await page.waitForURL("**/privacy");
  await page.getByRole("button", { name: tIn("ko", "이 기기의 ARU 데이터 모두 지우기") }).click();
  await page.getByRole("button", { name: tIn("ko", "모두 지우기"), exact: true }).click();

  // The refused area cannot be read back, so the page does not claim it is empty.
  await expect(page.locator('main [role="alert"]')).toHaveText(tIn("ko", "일부 데이터를 삭제하지 못했어요. 브라우저 저장공간 권한을 확인한 뒤 다시 시도해 주세요."));

  // And the survey held in memory is gone: /report has nothing to rebuild from.
  expect(await page.evaluate(() => localStorage.getItem("aru_last_result"))).toBeNull();
  await page.goBack();
  await page.waitForURL("**/survey");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await expect(page.locator("main button[aria-pressed]")).toHaveCount(4);
  await expect(page.locator('main button[aria-pressed="true"]')).toHaveCount(0);

  await context.close();
});
