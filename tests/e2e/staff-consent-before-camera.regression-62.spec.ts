import { expect, test, type Page } from "@playwright/test";

/**
 * A participant could not agree to a photo before it was taken.
 *
 * The research consent appeared only once the camera was open, below the shutter and off the
 * screen of a phone, while the photo takes itself about four seconds after the face is in place.
 * A photo without that consent keeps no numbers, so it was lost to a partner's study, and the
 * screen still said thank you. Staff mode now asks on the page before the camera.
 *
 * Found by following docs/poc/README.md from start to finish, 2026-12-29.
 */
const consent = (page: Page) => page.getByRole("checkbox", { name: /연구용 저장/ });

test.use({ locale: "ko-KR" });

test("staff mode asks before the camera opens, under the participant's number, and records it for them", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("aru.lang", "ko"));
  await page.goto("/scan?staff=1");
  await page.evaluate((session) => localStorage.setItem("gyeol_current_pilot_session_v1", JSON.stringify(session)), { participantId: "P101", sessionId: "P101-1", round: "poc", deviceId: "d", reviewerId: "r", startedAt: 1 });
  await page.reload();

  await expect(page.getByText("P101", { exact: true })).toBeVisible();
  await expect(consent(page)).not.toBeChecked();
  await consent(page).check();
  const events = await page.evaluate(() => JSON.parse(localStorage.getItem("gyeol_consent_events_v1") ?? "[]"));
  expect(events.at(-1)).toMatchObject({ kind: "learning_crop", granted: true, participantId: "P101", sessionId: "P101-1" });
  await expect(page.getByTestId("scan-start")).toBeVisible();
});

test("a visitor is not asked about research on the way to the camera", async ({ page }) => {
  await page.goto("/scan");
  await expect(page.getByTestId("scan-start")).toBeVisible();
  await expect(consent(page)).toHaveCount(0);
});
