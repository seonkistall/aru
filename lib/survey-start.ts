/**
 * What the quiz fills in on the visitor's behalf. It asks how skin feels, not what to
 * buy, so the product kind and the budget start here and are changed on the products
 * screen, where changing them shows something at once.
 */
import type { Category } from "./skus";
import type { TextureKey } from "./texture-type";
import { NO_BUDGET_LIMIT } from "./recommend";

export const CATEGORIES: readonly Category[] = ["클렌저", "토너", "에센스", "세럼", "크림", "선크림", "마스크팩", "아이크림"];

// Each chip stores the dearest price it lets through, so the recommender's `price <= budget`
// filter means what the label says. A limit above the dearest product would filter nothing,
// so there is none (`tests/recommend-says-what-it-did.test.ts`).
export const BUDGETS = [
  { label: "2만원 미만", won: 19000 },
  { label: "3만원 미만", won: 29000 },
  { label: "가격 상관없음", won: NO_BUDGET_LIMIT },
] as const;

export const START_BUDGET = NO_BUDGET_LIMIT;

/** A result saved with a limit that is no longer offered (39,000 and 49,000 were) is read as
 *  no limit. Kept, it went on filtering the picks with none of the three chips pressed. */
export function offeredBudget(won: number): number {
  return BUDGETS.some((band) => band.won === won) ? won : NO_BUDGET_LIMIT;
}

const START_CATEGORY: Record<TextureKey, Category> = {
  watergel: "세럼",
  jelly: "세럼",
  dew: "토너",
  foam: "클렌저",
  cream: "크림",
  balm: "크림",
  milk: "선크림",
  cotton: "토너",
};

export function startCategory(key: TextureKey): Category {
  return START_CATEGORY[key];
}
