import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

/**
 * The steps before the photo, where somebody could be left with nothing to do.
 *
 * An app's own browser may refuse the camera every time, and its screen led with "try again".
 * Light or framing may never pass, and the open camera then showed one button that stayed off.
 * And the button that opens the camera can be a screen below the picture: a study phone, which
 * asks for consent first, opened the camera with the participant's face scrolled out of sight.
 */
const en = (key: string) => tIn("en", key);
const questions = (page: Page) => page.locator('main a[href="/survey"]');

async function refuseCamera(page: Page, clipboardWorks: boolean, path = "/scan") {
  await page.addInitScript((works) => {
    localStorage.setItem("aru.lang", "en");
    const seen = window as unknown as { asked: number; copied?: string };
    seen.asked = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      seen.asked += 1;
      throw new DOMException("refused", "NotAllowedError");
    };
    Object.defineProperty(navigator, "clipboard", { value: works ? { writeText: async (text: string) => void (seen.copied = text) } : undefined });
    if (!works) document.execCommand = () => false;
  }, clipboardWorks);
  await page.goto(path);
  await page.getByTestId("scan-start").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en("카메라 화면을 열지 못했어요"));
}

const register = (page: Page, participantId: string) =>
  page.addInitScript((id) => localStorage.setItem("gyeol_current_pilot_session_v1", JSON.stringify({ participantId: id, sessionId: `${id}-1` })), participantId);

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

test.describe("inside an app's own browser", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36;KAKAOTALK 2511500" });

  test("a refused camera leads to the questions, or to this address in another browser", async ({ page }) => {
    await refuseCamera(page, true);
    await expect(questions(page)).toHaveClass(/btn-ink/);
    await page.getByRole("button", { name: en("이 페이지 주소 복사하기") }).click();
    await expect(page.getByText(en("주소를 복사했어요. Safari나 Chrome의 주소창에 붙여 넣어 주세요."))).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(page.url());

    const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
    const before = await asked();
    await page.getByRole("button", { name: en("다시 시도") }).click();
    await expect.poll(asked).toBeGreaterThan(before);
  });

  test("an address it will not copy is on the screen instead", async ({ page }) => {
    await refuseCamera(page, false);
    await page.getByRole("button", { name: en("이 페이지 주소 복사하기") }).click();
    await expect(page.getByText(page.url(), { exact: true })).toBeVisible();
  });

  for (const [who, id, links] of [["a partner's participant has no way on to the questions", "P101", 0], ["our own pilot's may still take them", "P001", 1]] as const) {
    test(`a study is sent to no other page: ${who}`, async ({ page }) => {
      await register(page, id);
      await refuseCamera(page, true, "/scan?staff=1");
      await expect(page.getByRole("button", { name: en("다시 시도") })).toHaveClass(/btn-ink/);
      await expect(page.getByRole("button", { name: en("이 페이지 주소 복사하기") })).toHaveCount(0);
      await expect(questions(page)).toHaveCount(links);
      await expect(page.getByText(en("Safari나 Chrome에서 열면 촬영할 수 있어요. 사진 없이 질문에만 답해도 결과를 볼 수 있어요."))).toHaveCount(links);
      await page.reload();
      await expect(page.getByText(id, { exact: true })).toBeVisible();
      await expect(questions(page)).toHaveCount(links);
    });
  }
});

test("an ordinary browser, where the camera can still be allowed, leads with trying again", async ({ page }) => {
  await refuseCamera(page, true);
  await expect(page.getByRole("button", { name: en("다시 시도") })).toHaveClass(/btn-ink/);
  await expect(questions(page)).toBeVisible();
  await expect(page.getByRole("button", { name: en("이 페이지 주소 복사하기") })).toHaveCount(0);
});

test("a camera that can take no photo offers the questions after a while, but not in a study", async ({ context }) => {
  test.setTimeout(60_000);
  const [visitor, study] = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all([openDarkCamera(visitor, "/scan"), openDarkCamera(study, "/scan?staff=1")]);
  await expect(questions(visitor)).toHaveCount(0);
  await expect(questions(visitor)).toBeInViewport({ timeout: 25_000 });
  await expect(questions(study)).toHaveCount(0);
  await questions(visitor).click();
  await visitor.waitForURL("**/survey");
});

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
