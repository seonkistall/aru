import type { Page } from "@playwright/test";

/**
 * Waits until the text is in the face it will keep. The web font's rules arrive after the
 * page's own script (lib/web-font.ts), so before that `document.fonts.ready` alone resolves
 * at once and a box would be measured in the browser's stand-in font.
 */
export async function fontsReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    if (document.fonts.size === 0) return false;
    // The files are asked for by the first layout that uses the new rules.
    void document.body.offsetWidth;
    return document.fonts.status === "loaded";
  });
}
