import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * /checkin's answers did not say which question they answer.
 *
 * Each due card asks 만족도 / 트러블 / 재구매, but the question was a plain <span> next
 * to a row of aria-pressed buttons, and a button's accessible name is only its answer.
 * In English both 트러블 and 재구매 are answered by "Yes" (Arabic gives نعم twice), so
 * a screen-reader user tabbing through a card heard "Yes, toggle button" twice and
 * could not tell a breakout from an intention to repurchase; with two products due,
 * nothing told the cards apart either. This is the page every re-engagement email
 * lands on. Each row is now a group named by its product and its question, both text
 * already on the card. Found by the cycle 117 bug hunt.
 *
 * 2026-12 redesign: the three questions are full sentences and headings of their own, and
 * the group is still named by the product and the question.
 */

const en = (key: string) => tIn("en", key);
const PRODUCTS = [en("레드 블레미쉬 수분 크림"), en("어성초 77 B3 징크 세럼")];
const LIKED = en("마음에 들었나요?");
const BREAKOUTS = en("쓰는 동안 트러블이 있었나요?");
const AGAIN = en("재구매할래요?");
/** Both "Yes" today: only the group says which question the button answers. */
const HAD_BREAKOUTS = en("있었어요");
const WOULD_BUY = en("할래요");

const row = (page: Page, product: string, question: string) => page.getByRole("group", { name: `${product} ${question}`, exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    ({ now, day }) => {
      localStorage.setItem("aru.lang", "en");
      if (localStorage.getItem("gyeol_purchases")) return;
      const use = (id: string, sku_id: string, name: string) => ({ id, sku_id, name, confirmedUse: true, ts: now - 15 * day });
      localStorage.setItem(
        "gyeol_purchases",
        JSON.stringify([use("use-cream", "cr3", "레드 블레미쉬 수분 크림"), use("use-serum", "sr1", "어성초 77 B3 징크 세럼")])
      );
    },
    { now: Date.now(), day: DAY_MS }
  );
});

test("each answer toggle is named by its product and its question", async ({ page }) => {
  await page.goto("/checkin");
  await expect(page.locator("main").getByRole("button", { name: en("기록하기"), exact: true })).toHaveCount(2);

  for (const product of PRODUCTS) {
    await expect(row(page, product, LIKED).getByRole("button")).toHaveText([en("별로예요"), en("보통이에요"), en("좋아요")]);
    await expect(row(page, product, BREAKOUTS).getByRole("button")).toHaveText([HAD_BREAKOUTS, en("없었어요")]);
    await expect(row(page, product, AGAIN).getByRole("button")).toHaveText([WOULD_BUY, en("아니요")]);
  }

  // Every toggle on the page sits inside one of those six groups.
  const toggles = page.locator("main button[aria-pressed]");
  await expect(toggles).toHaveCount(14);
  await expect(page.locator('main [role="group"] button[aria-pressed]')).toHaveCount(14);
});

test("answering inside a group still records that question", async ({ page }) => {
  await page.goto("/checkin");
  const [cream, serum] = PRODUCTS;
  const yes = row(page, cream, BREAKOUTS).getByRole("button", { name: HAD_BREAKOUTS, exact: true });
  await yes.click();
  await expect(yes).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, cream, AGAIN).getByRole("button", { name: WOULD_BUY, exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(row(page, serum, BREAKOUTS).getByRole("button", { name: HAD_BREAKOUTS, exact: true })).toHaveAttribute("aria-pressed", "false");
});
