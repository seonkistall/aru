import { expect, test } from "@playwright/test";
import { openReportTab } from "./support/quiz";

const survey = {
  type: "복합성",
  concerns: ["붉은기"],
  budget: 39000,
  avoid: [],
  category: "크림",
};

// Regression: ISSUE-009 — reminder opt-in omitted the active UI locale.
// Found by product QA on 2026-07-19.
// Report: .gstack/qa-reports/qa-report-aru-local-2026-07-19.md
//
// 2026-12 redesign: the form is found by its fields, which lets this run in all five
// languages; the reminder is written in the one sent here. The whole body is compared,
// because the consent next to it covers the address only and no survey answer may go along.
for (const lang of ["ko", "en", "ja", "zh", "ar"] as const) {
  test(`reminder opt-in sends the active locale, the address and nothing else under ${lang}`, async ({ page }) => {
    const bodies: unknown[] = [];
    await page.route("**/api/reengage/subscribe", async (route) => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    await page.addInitScript(([l, value]) => {
      localStorage.setItem("aru.lang", l as string);
      sessionStorage.setItem("gyeol_survey", JSON.stringify(value));
    }, [lang, survey]);
    await page.goto("/report");
    await openReportTab(page, 2);

    const form = page.locator("main form");
    await form.locator('input[type="email"]').fill("person@example.com");
    await form.getByRole("checkbox").check();
    await form.getByRole("button").click();

    await expect(page.getByRole("status")).toBeVisible();
    expect(bodies).toEqual([{ email: "person@example.com", consent: true, locale: lang }]);
  });
}
