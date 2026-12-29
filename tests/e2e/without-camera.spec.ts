import { expect, test, type Page } from "@playwright/test";

/**
 * The button that opens the camera can be a screen below the picture: a study phone, which asks
 * for consent first, opened the camera with the participant's face scrolled out of sight.
 */
/** A camera in the dark: open, and never good enough for a photo. */
async function openDarkCamera(page: Page, path: string) {
  await page.addInitScript(() => {
    localStorage.setItem("aru.lang", "en");
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d")!;
    setInterval(() => context.fillRect(0, 0, canvas.width, canvas.height), 100);
    const stream = canvas.captureStream(10);
    navigator.mediaDevices.getUserMedia = async () => stream;
  });
  await page.goto(path);
  await page.getByTestId("scan-start").click();
  await expect(page.getByTestId("scan-capture")).toBeVisible();
}

for (const [name, path, viewport] of [
  ["on a small phone", "/scan", { width: 375, height: 553 }],
  ["on a study phone, below the consent boxes", "/scan?staff=1", { width: 390, height: 664 }],
] as const) {
  test(`the camera opens with the whole picture on screen, ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openDarkCamera(page, path);
    // Not 1: the frame's height is not a whole number of pixels.
    await expect(page.locator("video")).toBeInViewport({ ratio: 0.99 });
  });
}
