import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { openReportTab } from "./support/quiz";

/**
 * Two /report defects found by the cycle 115 bug hunt.
 *
 * 1. The 추천 기준 sentence listed "T존 유분" for an oil level-1 reading. recommend()
 *    adds 유분 only at level 2 (effectiveConcerns, lib/recommend.ts), so the picks and
 *    routine for oil 1 are those for oil 0, and /survey's hint for the same reading had
 *    just said the photo showed little. The sentence now uses the same threshold.
 *
 * 2. The routine step's email opt-in lost its confirmation when the visitor went to
 *    the picks step and back: the box is rendered only on that step, so it remounted
 *    with an empty form. It now remembers, until reload, that this tab opted in.
 *
 * 2026-12 redesign: both are where they were, the basis under its own heading at the foot
 * of the products tab and the opt-in at the foot of the routine tab. They are found by
 * that heading and by the form's own fields, because the sentences are still being edited.
 */

const SURVEY = { type: "지성", concerns: [], budget: 29000, avoid: [], category: "토너" };

function readsWithOil(level: number) {
  const calm = { value: "안정", level: 0, calm: true };
  return {
    oil: { value: level >= 2 ? "유분 많음" : "유분 약간", level, calm: false },
    pores: calm,
    redness: calm,
    overall: { value: "균형", level: 1, calm: false },
    headline: "피부 컨디션이 비교적 안정적이에요",
    narrative: "",
    confidence: 0.9,
    confidenceLabel: "높음",
    retakeRecommended: false,
    retakeReasons: [],
    signals: [{ label: "조명", ok: true, detail: "빛이 충분해요" }],
    source: "roi-calibrated",
    raw: {},
  };
}

async function seed(page: Page, oil: number | null) {
  await page.addInitScript(
    ([survey, reads, scan]) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", survey as string);
      if (reads) sessionStorage.setItem("gyeol_reads", reads as string);
      if (scan) sessionStorage.setItem("gyeol_scan", scan as string);
    },
    [
      JSON.stringify(SURVEY),
      oil === null ? null : JSON.stringify(readsWithOil(oil)),
      oil === null ? null : JSON.stringify({ oil, redness: 0, pores: 0, confidence: 0.9, retakeRecommended: false, source: "roi-calibrated" }),
    ] as const,
  );
}

for (const [oil, listed] of [[1, false], [2, true]] as const) {
  test(`the basis sentence ${listed ? "lists" : "does not list"} T존 유분 for an oil level-${oil} scan`, async ({ page }) => {
    await seed(page, oil);
    await page.goto("/report");
    await openReportTab(page, 1);
    const basis = page.locator("section").filter({ has: page.getByRole("heading", { name: tIn("ko", "추천 기준") }) });
    // The basis is there and names what these answers were.
    await expect(basis).toContainText(tIn("ko", SURVEY.type));
    if (listed) {
      await expect(basis).toContainText(tIn("ko", "T존 유분"));
      return;
    }
    await expect(basis).not.toContainText(tIn("ko", "T존 유분"));
    // Nothing else stood out in this reading either, so there is no camera sentence at all.
    // It used to be written with "전반적으로 안정적인" where the list of signals goes.
    const [opening] = tIn("ko", "카메라에서 확인한 {signals}도 함께 참고했어요.").split("{signals}");
    await expect(basis).not.toContainText(opening);
  });
}

const optIn = (page: Page) => page.locator("main form").filter({ has: page.locator('input[type="email"]') });
/** The sentence that takes the form's place. Nothing else on the routine tab has the role. */
const confirmation = (page: Page) => page.getByRole("status");

async function signUp(page: Page, email: string) {
  await optIn(page).locator('input[type="email"]').fill(email);
  await optIn(page).getByRole("checkbox").check();
  await optIn(page).getByRole("button").click();
  await expect(confirmation(page)).toHaveText(/\S/);
  await expect(optIn(page)).toHaveCount(0);
}

test("the opt-in confirmation survives leaving the routine step and coming back", async ({ page }) => {
  let posts = 0;
  await page.route("**/api/reengage/subscribe", (route) => {
    posts += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await seed(page, null);
  await page.goto("/report");
  await openReportTab(page, 2);
  await signUp(page, "reader@example.com");

  await openReportTab(page, 1);
  await expect(page.getByTestId("product-card").first()).toBeVisible();
  await openReportTab(page, 2);

  await expect(confirmation(page)).toHaveText(/\S/);
  await expect(optIn(page)).toHaveCount(0);
  expect(posts).toBe(1);
});

// The memory is per person: on a shared pilot device the next participant in the same
// tab must still get the form (the cycle 115 review's case).
test("the next pilot participant in the same tab still gets the opt-in form", async ({ page }) => {
  await page.route("**/api/reengage/subscribe", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }),
  );
  await seed(page, null);
  const setParticipant = (id: string) =>
    page.evaluate((participantId) => {
      localStorage.setItem(
        "gyeol_current_pilot_session_v1",
        JSON.stringify({ participantId, sessionId: `S-${participantId}`, round: "1", deviceId: "D1", reviewerId: "R1", startedAt: 1 }),
      );
    }, id);
  await page.goto("/report");
  await expect(page.getByTestId("type-reveal")).toBeVisible();
  await setParticipant("P001");
  await openReportTab(page, 2);
  await signUp(page, "p001@example.com");

  await setParticipant("P002");
  await openReportTab(page, 1);
  await openReportTab(page, 2);
  await expect(optIn(page)).toBeVisible();
  await expect(optIn(page).locator('input[type="email"]')).toHaveValue("");
  await expect(confirmation(page)).toHaveCount(0);
});
