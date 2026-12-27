import { expect, test } from "@playwright/test";
import { openReportTab } from "./support/quiz";

const survey = {
  type: "복합성",
  concerns: ["붉은기"],
  budget: 39000,
  avoid: [],
  category: "크림",
};

// Regression: ISSUE-005 — a syntactically invalid email was sent to the API.
// Found by product QA on 2026-07-19.
// Report: .gstack/qa-reports/qa-report-aru-local-2026-07-19.md
//
// 2026-12 redesign: the form is at the foot of the routine tab and is found by its fields.
// The same press on a good address closes each case, so that "nothing was sent" is a fact
// about the address and not about a button that does nothing.
for (const [name, address, flaw] of [
  ["no @", "not-an-email", "typeMismatch"],
  // type=email alone lets this one through, and the route refuses it.
  ["no dot in the domain", "kim@gmail", "patternMismatch"],
] as const) {
  test(`reminder opt-in blocks an address with ${name} before the network`, async ({ page }) => {
    const sent: string[] = [];
    await page.route("**/api/reengage/subscribe", (route) => {
      sent.push(route.request().postDataJSON().email);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    });
    await page.addInitScript((value) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", JSON.stringify(value));
    }, survey);
    await page.goto("/report");
    await openReportTab(page, 2);

    const form = page.locator("main form");
    const email = form.locator('input[type="email"]');
    await email.fill(address);
    await form.getByRole("checkbox").check();
    await form.getByRole("button").click();

    // The browser puts the visitor back in the field it refused. Had it let the address
    // through, the form would be on its way out.
    await expect(email).toBeFocused();
    expect(await email.evaluate((input: HTMLInputElement, key) => input.validity[key], flaw)).toBe(true);
    expect(sent).toEqual([]);

    await email.fill("kim@example.com");
    await form.getByRole("button").click();
    await expect(form).toHaveCount(0);
    expect(sent).toEqual(["kim@example.com"]);
  });
}
