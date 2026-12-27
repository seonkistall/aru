/**
 * What the quiz fills in on the visitor's behalf. It asks how skin feels, not what to
 * buy, so the product kind and the budget start here and are changed on the products
 * screen, where changing them shows something at once.
 */
import type { Category } from "./skus";
import type { TextureKey } from "./texture-type";
import { NO_BUDGET_LIMIT } from "./recommend";

export const CATEGORIES: readonly Category[] = ["클렌저", "토너", "에센스", "세럼", "크림", "선크림", "마스크팩", "아이크림"];

// Each chip stores its band's CEILING, so the recommender's `price <= budget` filter means
// what the label says.
export const BUDGETS = [
  { label: "1만원대", won: 19000 },
  { label: "2만원대", won: 29000 },
  { label: "3만원대", won: 39000 },
  { label: "4만원대", won: 49000 },
  { label: "가격 상관없음", won: NO_BUDGET_LIMIT },
] as const;

export const START_BUDGET = NO_BUDGET_LIMIT;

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
