import { expect, test, type Page } from "@playwright/test";
import { EN } from "@/lib/i18n/en";
import { TEXTURE_COPY } from "@/lib/texture-copy";

/**
 * Three focus and naming gaps, first found on /report, /scan and /studio.
 *
 * /report: "Next: …" on the middle step opened the last step, which has no "Next", and
 * "Back" there opened the first step, which has no "Back". Each removed the button that
 * had just been pressed, and focus fell to <body>. Every Next and Back press now moves
 * focus to the page heading, which names the new step.
 *
 * /scan: the "Learn more about photo and data use" sheet is an aria-modal dialog, and it
 * never received focus: it stayed on the button behind the sheet. Closing it with Close
 * removed the focused button and focus fell to <body>. Focus now moves to the dialog
 * when it opens and back to the button that opened it when it closes.
 *
 * /studio: the four emphasis toggles were each named only by their text, so all four
 * were "Calm" on the default card. Each is now named by its text and then its row's name
 * field, e.g. "Calm Oil", and follows that field when it is renamed.
 *
 * Driven by keyboard where focus is the point (focus, Enter, Escape), in English, the
 * language a visitor with no saved choice gets; the strings are lib/i18n/en.ts's. /scan
 * reaches its live-camera state through the canvas `captureStream()` shim that
 * tests/e2e/mobile-layout.spec.ts uses.
 *
 * Found by the cycle 117 bug hunt; fixed in cycle 118.
 *
 * 2026-12 redesign: /report keeps its Next and Back and gained a third button that removes
 * itself, "see products" under the type. /studio has no toggles any more, so the naming
 * half moved to the two new screens that repeat one set of words: the weekly log asks three
 * questions with the same three answers, and /care gives every product the same button. The
 * product cards on /report repeat their shop link and their "start using" button too.
 */

const SURVEY = { type: "복합성", concerns: [], budget: 999999, avoid: [], category: "세럼", feel: { bare: 1, noon: 3, react: 1 } };
const TYPE_NAME = EN[TEXTURE_COPY.jelly.name];
const STEP_HEADINGS = [TYPE_NAME, EN["{name} 피부에 맞춘 제품"].replace("{name}", TYPE_NAME), EN["오늘부터 가볍게 시작할 루틴"]];

const seed = (page: Page) =>
  page.addInitScript(
    ([survey, now]) => {
      localStorage.setItem("aru.lang", "en");
      sessionStorage.setItem("gyeol_survey", JSON.stringify(survey));
      localStorage.setItem("aru_last_result", JSON.stringify({ survey, scan: null, reads: null, ts: now }));
    },
    [SURVEY, Date.now()] as const,
  );

const FAKE_CAMERA = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d")!;
  let tick = 0;
  const paint = () => {
    tick += 1;
    context.fillStyle = "#c98b6b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = `rgb(${210 + (tick % 8)}, 176, 152)`;
    context.beginPath();
    context.ellipse(320, 240, 130, 170, 0, 0, Math.PI * 2);
    context.fill();
  };
  paint();
  setInterval(paint, 100);
  const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(10);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => stream } });
};

test("/report: Next and Back move focus to the new step's heading", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  // Enter on a button that is not hydrated yet does nothing.
  await page.waitForLoadState("networkidle");

  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: /^Next: / });
  const back = page.getByRole("button", { name: EN["이전"], exact: true });
  const press = async (button: typeof next) => {
    await button.focus();
    await page.keyboard.press("Enter");
  };

  // Loading the page moves focus nowhere.
  await expect(next).toBeVisible();
  await expect(heading).toHaveText(STEP_HEADINGS[0]);
  await expect(heading).not.toBeFocused();

  await press(next);
  await expect(heading).toHaveText(STEP_HEADINGS[1]);
  await expect(heading).toBeFocused();

  // The middle step's Next opens the last step, which has no Next.
  await press(next);
  await expect(heading).toHaveText(STEP_HEADINGS[2]);
  await expect(next).toHaveCount(0);
  await expect(heading, "Next removed itself and focus did not move to the step heading").toBeFocused();

  await press(back);
  await expect(heading).toHaveText(STEP_HEADINGS[1]);
  await expect(heading).toBeFocused();

  // The middle step's Back opens the first step, which has no Back.
  await press(back);
  await expect(heading).toHaveText(STEP_HEADINGS[0]);
  await expect(back).toHaveCount(0);
  await expect(heading, "Back removed itself and focus did not move to the step heading").toBeFocused();

  // The button under the type opens the products and goes away with the type.
  const products = page.getByRole("button", { name: EN["나에게 맞는 제품 보기"], exact: true });
  await press(products);
  await expect(heading).toHaveText(STEP_HEADINGS[1]);
  await expect(products).toHaveCount(0);
  await expect(heading, "the products button removed itself and focus did not move to the step heading").toBeFocused();

  // A step tab keeps focus on itself.
  const lastTab = page.getByRole("tab").nth(2);
  await lastTab.focus();
  await page.keyboard.press("Enter");
  await expect(heading).toHaveText(STEP_HEADINGS[2]);
  await expect(lastTab).toBeFocused();
});

test("/scan: the info sheet takes focus when it opens and gives it back when it closes", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("aru.lang", "en");
    } catch {
      /* English is also the default with nothing saved */
    }
  });
  await context.addInitScript(FAKE_CAMERA);
  const page = await context.newPage();
  await page.goto("/scan");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("scan-start").click();

  const opener = page.getByRole("button", { name: EN["사진과 데이터 사용 자세히 보기"], exact: true });
  const dialog = page.getByRole("dialog", { name: EN["촬영 팁과 동의 안내"], exact: true });
  await expect(opener).toBeVisible({ timeout: 30_000 });

  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog, "the dialog opened but focus stayed on the button behind it").toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(dialog).toBeFocused();
  const close = dialog.getByRole("button", { name: EN["닫기"], exact: true });
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(opener, "Close removed itself and focus did not return to the opener").toBeFocused();

  await context.close();
});

test("/log: the same three answers are told apart by the question they are under", async ({ page }) => {
  await seed(page);
  await page.goto("/log");
  const groups = page.getByRole("main").getByRole("group");
  await expect(groups).toHaveCount(3);

  const names: string[] = [];
  for (const group of await groups.all()) {
    // The visible question is the name, so what is heard is what is on the screen.
    const question = (await group.locator("xpath=preceding-sibling::h2[1]").innerText()).trim();
    expect(question).not.toBe("");
    await expect(group).toHaveAccessibleName(question);
    for (const answer of await group.getByRole("button").allInnerTexts()) names.push(`${answer.trim()}, ${question}`);
  }
  expect(names).toHaveLength(9);
  expect(new Set(names).size, `names: ${JSON.stringify(names)}`).toBe(9);
});

test("/care: the same shop button says which product it is for", async ({ page }) => {
  await seed(page);
  await page.goto("/care");
  const products = page.getByTestId("care-product");
  await expect(products).toHaveCount(3);

  const heard: string[] = [];
  for (const product of await products.all()) {
    const name = (await product.getByRole("heading", { level: 2 }).innerText()).trim();
    // The shop, then the toggle for the other shops: same words on every product.
    for (const button of await product.getByRole("button").all()) {
      await expect(button).toHaveAccessibleDescription(name);
      heard.push(`${(await button.innerText()).trim()}, ${name}`);
    }
  }
  expect(heard).toHaveLength(6);
  expect(new Set(heard).size, `heard: ${JSON.stringify(heard)}`).toBe(6);
});

test("/report: the same link and button on every card say which product they are for", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await page.getByRole("tab").nth(1).click();
  const cards = page.getByTestId("product-card");
  await expect(cards).toHaveCount(3);

  for (const card of await cards.all()) {
    const product = (await card.getByRole("heading", { level: 2 }).innerText()).trim();
    for (const control of [card.getByRole("link"), card.getByRole("button")]) {
      await expect(control).toHaveCount(1);
      // In its name or in its description: either is read out with the control.
      const heard = await control.evaluate((element) => {
        const ids = `${element.getAttribute("aria-labelledby") ?? ""} ${element.getAttribute("aria-describedby") ?? ""}`.split(/\s+/).filter(Boolean);
        return [element.getAttribute("aria-label") ?? "", element.textContent ?? "", ...ids.map((id) => document.getElementById(id)?.textContent ?? "")].join(" ");
      });
      expect.soft(heard, `a control on the card of "${product}" does not say so`).toContain(product);
    }
  }
});
