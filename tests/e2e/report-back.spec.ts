import { expect, test, type Page } from "@playwright/test";
import { finishQuiz, openReportTab } from "./support/quiz";

/**
 * Back on /report. Its three steps used to share one history entry, so Back from the
 * products or the routine dropped the visitor on question 1 of the test they had just
 * finished: on Android that is the system gesture, and it is how people leave a list.
 * Now Back returns to the type, and the next one leaves the way they came in.
 */
const SURVEY = { type: "복합성", concerns: [], category: "세럼", budget: 999999, avoid: [], feel: { bare: 1, noon: 3, react: 1 } };

const seed = (page: Page, lang = "en") =>
  page.addInitScript(
    ([survey, l]) => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", JSON.stringify(survey));
    },
    [SURVEY, lang] as const,
  );

const onTab = (page: Page, index: number) => expect(page.getByRole("tab").nth(index)).toHaveAttribute("aria-selected", "true");

test("after the test, Back goes from the products to the type and then home, never to a question", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-primary-action]").click();
  await page.waitForURL("**/survey");
  await finishQuiz(page);

  await openReportTab(page, 1);
  await openReportTab(page, 2);
  await page.goBack();
  await expect(page).toHaveURL(/\/report$/);
  await onTab(page, 0);
  await expect(page.getByTestId("type-reveal")).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("Forward returns to the step Back left", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await openReportTab(page, 2);
  await page.goBack();
  await onTab(page, 0);
  await page.goForward();
  await onTab(page, 2);
});

test("going back to the type by its tab leaves nothing extra for Back to walk through", async ({ page }) => {
  await seed(page);
  await page.goto("/privacy");
  await page.goto("/report");
  for (let i = 0; i < 3; i += 1) {
    await openReportTab(page, 1);
    await openReportTab(page, 0);
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/privacy$/);
});

test("a reload on the products stays there, and Back still returns to the type", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await openReportTab(page, 1);
  await page.reload();
  await onTab(page, 1);
  await page.goBack();
  await expect(page).toHaveURL(/\/report$/);
  await onTab(page, 0);
});

test("coming back from another screen lands on the step that was left", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await openReportTab(page, 1);
  await page.locator('nav a[href="/care"]').click();
  await page.waitForURL("**/care");
  await page.goBack();
  await expect(page).toHaveURL(/\/report$/);
  await onTab(page, 1);
  await page.goBack();
  await onTab(page, 0);
});

test("a language switch on the products keeps the step and its way back", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await openReportTab(page, 1);
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("option", { name: "한국어" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await onTab(page, 1);
  await page.goBack();
  await expect(page).toHaveURL(/\/report$/);
  await onTab(page, 0);
});
