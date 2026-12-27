import { expect, test } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

/**
 * /privacy's "delete all device data" flow lost keyboard focus at every step.
 *
 * Each step swaps one block for another: "Delete all ARU data on this device" is
 * replaced by the confirmation (its heading, Cancel and Delete everything), Cancel
 * brings the first button back, and Delete everything is replaced by the "deleted"
 * status line. The button that had just been pressed was unmounted every time and
 * nothing took focus, so it fell to <body>. A keyboard user had to Tab from the top of
 * the page to find the confirmation, and a screen-reader user heard nothing at all:
 * the confirmation is not a live region, and the status line is mounted already
 * holding its text, which screen readers commonly do not announce. Focus now moves to
 * the confirmation heading, back to the restored delete button on Cancel, and to the
 * status line once the data is gone. The error outcome keeps its role="alert".
 *
 * Driven by keyboard alone (focus, Enter, Tab), in English, the language a visitor
 * with no saved choice gets; the strings are lib/i18n/en.ts's.
 *
 * Found by the cycle 117 bug hunt.
 *
 * 2026-12 redesign: the page is plain sections and the flow is unchanged; the texts are
 * read from the dictionary now. The tests after the first hold the buttons that delete one
 * kind of data to the same rule: nothing is left to delete after the press, and a button
 * that turns `disabled` under it drops focus to <body> just as unmounting it did.
 */

const DELETE_ALL = tIn("en", "이 기기의 ARU 데이터 모두 지우기");
const CONFIRM_HEADING = tIn("en", "이 기기의 데이터를 모두 지울까요?");
const CANCEL = tIn("en", "취소");
const DELETE_EVERYTHING = tIn("en", "모두 지우기");
const DONE = tIn("en", "이 기기에 저장된 ARU 데이터를 모두 지웠어요.");

test("the delete flow keeps keyboard focus on what replaced the pressed button", async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("aru.lang", "en");
    } catch {
      /* English is also the default with nothing saved */
    }
  });
  await page.goto("/privacy");
  // Enter on a button that is not hydrated yet does nothing.
  await page.waitForLoadState("networkidle");

  const deleteAll = page.getByRole("button", { name: DELETE_ALL, exact: true });
  const confirmHeading = page.getByRole("heading", { name: CONFIRM_HEADING, exact: true });
  const cancel = page.getByRole("button", { name: CANCEL, exact: true });
  const deleteEverything = page.getByRole("button", { name: DELETE_EVERYTHING, exact: true });

  // Loading the page moves focus nowhere.
  await expect(deleteAll).toBeVisible();
  await expect(deleteAll).not.toBeFocused();

  await deleteAll.focus();
  await page.keyboard.press("Enter");
  await expect(confirmHeading, "the confirmation appeared but focus did not move to it").toBeFocused();

  // From the heading, Tab reaches the confirmation's own controls in order.
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(deleteAll, "Cancel restored the delete button but focus did not return to it").toBeFocused();

  await page.keyboard.press("Enter");
  await expect(confirmHeading).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(deleteEverything).toBeFocused();
  await page.keyboard.press("Enter");

  const done = page.getByRole("status").filter({ hasText: DONE });
  await expect(done).toHaveText(DONE);
  await expect(done, "the data was deleted but focus did not move to the outcome").toBeFocused();
});

// Each deletes one kind of data and then has nothing left to delete.
const ONE_KIND = [
  { button: "주간 기록과 화장대 지우기", key: "aru_skin_log_v1", row: { base: "dew", shine: 1, thirst: 1, quick: 1 } },
  { button: "제품·상담 링크 기록 삭제", key: "gyeol_care_intents", row: { id: "intent", kind: "purchase", label: "link", href: "https://example.com", locale: "en" } },
  { button: "동의 기록 삭제", key: "gyeol_consent_events_v1", row: { id: "event" } },
];

for (const { button, key, row } of ONE_KIND) {
  test(`"${tIn("en", button)}" does not drop focus when there is nothing left to delete`, async ({ page }) => {
    await page.addInitScript(
      ([k, value]) => {
        localStorage.setItem("aru.lang", "en");
        localStorage.setItem(k, JSON.stringify([{ ...(JSON.parse(value) as object), ts: Date.now() }]));
      },
      [key, JSON.stringify(row)] as const,
    );
    await page.goto("/privacy");
    await page.waitForLoadState("networkidle");

    const remove = page.getByRole("button", { name: tIn("en", button), exact: true });
    await expect(remove).toBeEnabled();
    await remove.focus();
    await page.keyboard.press("Enter");
    await expect(remove).toBeDisabled();
    expect(JSON.parse((await page.evaluate((k) => localStorage.getItem(k), key)) ?? "[]")).toEqual([]);
    // Where it goes is the page's choice; nowhere is not.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName), { message: "the data was deleted and focus fell to <body>", timeout: 3_000 })
      .not.toBe("BODY");
  });
}
