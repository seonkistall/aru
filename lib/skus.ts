/**
 * Curated product catalog (structured like an olive young / 화해 feed so a real
 * partner integration can drop in). Copy describes cosmetic fit only — no
 * medical/guaranteed-efficacy claims (efficacyClean-safe). Ingredients are
 * referenced by key into lib/ingredients.ts so the UI can render tags and the
 * engine can match ingredient roles to concerns.
 *
 * NOTE: name, size, price, `ingredientKeys` and `freeOf` were checked against published
 * listings in December 2026 (search results only; no pack and no page was opened).
 *   - `name` and `brand` are what Korean shops print, because the shop links search for them.
 *     The web search for a reader elsewhere takes their English names from lib/i18n/en.ts, so
 *     those have to be the names shops abroad list.
 *   - `price` is the Korean list price of that size. Shops usually sell below it, and it is
 *     never shown as a live price.
 *   - `ingredientKeys` holds only ingredients seen on a published list of that product.
 *   - `freeOf` is a claim someone may choose by because of an allergy. It holds only what a
 *     complete list or the brand itself supports. Unsure means leave it out: the product is
 *     then offered with "check the ingredients" and not as a safe match.
 *
 * NOTE: images under /public/textures are renders of a texture (scripts/textures),
 * not photos of the product or its pack, and the screens that show them say so.
 */

import { buildCommerceLinks, primaryCommerceLink, type CommerceLink } from "./commerce";
import { ingredientNames, type IngredientRole } from "./ingredients";

export type SkinType = "지성" | "건성" | "복합성" | "민감성" | "중성";
export type Concern =
  | "모공"
  | "블랙헤드"
  | "붉은기"
  | "건조"
  | "수분부족"
  | "유분"
  | "트러블"
  | "잡티"
  | "칙칙함"
  | "각질"
  | "탄력"
  | "민감";
export type Avoid = "향료" | "알코올" | "에센셜오일" | "파라벤" | "실리콘" | "인공색소" | "광물성오일";
export type Category = "클렌저" | "토너" | "에센스" | "세럼" | "크림" | "선크림" | "마스크팩" | "아이크림";
export type Tone = "safe" | "value" | "gentle";

export type Sku = {
  id: string;
  brand: string;
  name: string;
  category: Category;
  price: number;
  volume?: string;
  forTypes: SkinType[];
  /** What it is mainly for comes first (`pickForConcern` goes by the order). */
  concerns: Concern[];
  ingredientKeys: string[];
  keyIngredients: string[]; // derived display names (kept for existing readers)
  freeOf: Avoid[];
  highlights: string[];
  texture?: string;
  image?: string;
  tone: Tone;
  buyUrl: string;
  commerceLinks: CommerceLink[];
};

type SkuInput = Omit<Sku, "buyUrl" | "commerceLinks" | "keyIngredients">;

function sku(input: SkuInput): Sku {
  const commerceLinks = buildCommerceLinks(input);
  return {
    ...input,
    keyIngredients: ingredientNames(input.ingredientKeys).slice(0, 3),
    commerceLinks,
    buyUrl: primaryCommerceLink({ commerceLinks }).href,
  };
}

// Which ingredient roles help each concern — powers ingredient-aware scoring so
// the recommendation reads as "chosen for your concern", not a random match.
export const CONCERN_ROLES: Record<Concern, IngredientRole[]> = {
  모공: ["피지밸런스", "결케어", "각질케어"],
  블랙헤드: ["각질케어", "피지밸런스"],
  붉은기: ["진정", "장벽"],
  건조: ["보습", "장벽"],
  수분부족: ["수분", "보습"],
  유분: ["피지밸런스"],
  트러블: ["진정", "피지밸런스"],
  잡티: ["톤케어"],
  칙칙함: ["톤케어"],
  각질: ["각질케어", "수분"],
  탄력: ["탄력케어"],
  민감: ["진정", "장벽"],
};

export function budgetBand(price: number): string {
  if (price < 10000) return "1만원 미만";
  if (price < 20000) return "1만원대";
  if (price < 30000) return "2만원대";
  if (price < 40000) return "3만원대";
  return "4만원 이상";
}

export const SKUS: Sku[] = [
  // ── 클렌저 ──────────────────────────────────────────────
  sku({
    id: "cl1", image: "/textures/cl1.webp", brand: "라운드랩", name: "자작나무 수분 클렌저", category: "클렌저",
    price: 15000, volume: "150ml",
    forTypes: ["지성", "복합성", "건성", "중성"], concerns: ["유분", "건조", "민감"],
    ingredientKeys: ["birch", "glycerin", "hyaluronic"], freeOf: ["인공색소"],
    highlights: ["약산성", "촉촉 세정", "저자극"], texture: "젤", tone: "safe",
  }),
  sku({
    id: "cl2", image: "/textures/cl2.webp", brand: "이즈앤트리", name: "참마 비건 약산성 클렌저", category: "클렌저",
    price: 20000, volume: "120ml",
    forTypes: ["민감성", "건성", "중성"], concerns: ["건조", "붉은기", "수분부족"],
    ingredientKeys: ["hyaluronic", "panthenol", "glycerin"], freeOf: ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "광물성오일"],
    highlights: ["약산성", "무향", "히알루론산"], texture: "젤", tone: "gentle",
  }),
  sku({
    id: "cl3", image: "/textures/cl3.webp", brand: "닥터지", name: "약산성 레드 블레미쉬 클리어 수딩 폼", category: "클렌저",
    price: 20000, volume: "150ml",
    forTypes: ["지성", "복합성", "민감성"], concerns: ["트러블", "붉은기", "유분"],
    ingredientKeys: ["centella", "bha", "madecassoside"], freeOf: ["알코올", "인공색소"],
    highlights: ["시카", "번들거림 케어"], texture: "폼", tone: "value",
  }),

  // ── 토너 ────────────────────────────────────────────────
  sku({
    id: "tn1", image: "/textures/tn1.webp", brand: "아누아", name: "어성초 77 히알루론산 수분 진정 토너", category: "토너",
    price: 25000, volume: "250ml",
    forTypes: ["지성", "복합성", "민감성"], concerns: ["트러블", "붉은기", "모공"],
    ingredientKeys: ["heartleaf", "betaine", "panthenol"], freeOf: ["향료", "알코올", "파라벤"],
    highlights: ["어성초 77%", "진정", "무알콜"], texture: "워터리", tone: "value",
  }),
  sku({
    id: "tn2", image: "/textures/tn2.webp", brand: "라운드랩", name: "1025 독도 토너", category: "토너",
    price: 15000, volume: "200ml",
    forTypes: ["지성", "복합성", "건성", "중성"], concerns: ["유분", "모공", "건조", "각질"],
    ingredientKeys: ["deepsea", "panthenol", "betaine"], freeOf: ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"],
    highlights: ["해양심층수", "순한 각질케어"], texture: "워터리", tone: "safe",
  }),
  sku({
    id: "tn3", image: "/textures/tn3.webp", brand: "브링그린", name: "티트리 시카 수딩 토너", category: "토너",
    price: 15000, volume: "250ml",
    forTypes: ["지성", "복합성", "민감성"], concerns: ["트러블", "붉은기", "민감"],
    ingredientKeys: ["centella", "panthenol", "betaine"], freeOf: ["향료", "알코올", "파라벤", "실리콘", "광물성오일"],
    highlights: ["티트리 시카", "무알콜"], texture: "워터리", tone: "gentle",
  }),

  // ── 에센스 ──────────────────────────────────────────────
  sku({
    id: "es1", image: "/textures/es1.webp", brand: "코스알엑스", name: "어드벤스드 스네일 96 뮤신 파워 에센스", category: "에센스",
    price: 23000, volume: "100ml",
    forTypes: ["건성", "복합성", "중성"], concerns: ["수분부족", "탄력", "칙칙함"],
    ingredientKeys: ["betaine", "hyaluronic", "panthenol"], freeOf: ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"],
    highlights: ["스네일 96%", "결 정돈"], texture: "에센스", tone: "value",
  }),
  sku({
    id: "es2", image: "/textures/es2.webp", brand: "아이소이", name: "브라이트닝 카밍 스팟 세럼", category: "에센스",
    price: 24500, volume: "35ml",
    forTypes: ["건성", "민감성", "중성"], concerns: ["칙칙함", "잡티", "수분부족"],
    ingredientKeys: ["madecassoside", "niacinamide", "panthenol"], freeOf: ["파라벤", "인공색소", "광물성오일", "실리콘"],
    highlights: ["로즈", "톤 정돈"], texture: "에센스", tone: "gentle",
  }),

  // ── 세럼 ────────────────────────────────────────────────
  sku({
    id: "sr1", image: "/textures/sr1.webp", brand: "아누아", name: "어성초 77 B3 징크 트러블 세럼", category: "세럼",
    price: 32000, volume: "30ml",
    forTypes: ["지성", "복합성", "민감성"], concerns: ["트러블", "붉은기", "모공", "유분"],
    ingredientKeys: ["heartleaf", "niacinamide", "panthenol"], freeOf: ["향료", "알코올", "파라벤"],
    highlights: ["어성초 77%", "피지·진정"], texture: "세럼", tone: "value",
  }),
  sku({
    id: "sr2", image: "/textures/sr2.webp", brand: "토리든", name: "다이브인 저분자 히알루론산 세럼", category: "세럼",
    price: 22000, volume: "50ml",
    forTypes: ["건성", "민감성", "복합성", "중성"], concerns: ["건조", "수분부족", "붉은기"],
    ingredientKeys: ["hyaluronic", "allantoin", "betaine"], freeOf: ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "광물성오일"],
    highlights: ["5D 히알루론산", "속당김 케어"], texture: "세럼", tone: "gentle",
  }),
  sku({
    id: "sr3", image: "/textures/sr3.webp", brand: "넘버즈인", name: "5번 글루타치온C 흔적 앰플", category: "세럼",
    price: 28000, volume: "30ml",
    forTypes: ["복합성", "중성", "지성"], concerns: ["잡티", "칙칙함", "모공"],
    ingredientKeys: ["vitc_derivative", "niacinamide", "tranexamic"], freeOf: ["향료", "에센셜오일", "인공색소"],
    highlights: ["비타민C 유도체", "톤 정돈"], texture: "세럼", tone: "value",
  }),
  sku({
    id: "sr4", image: "/textures/sr4.webp", brand: "메디큐브", name: "제로 모공 원데이 펩타이드 세럼", category: "세럼",
    price: 24800, volume: "30ml",
    forTypes: ["지성", "복합성"], concerns: ["모공", "블랙헤드", "각질", "유분"],
    ingredientKeys: ["pha", "lha", "niacinamide"], freeOf: ["향료", "알코올", "파라벤"],
    highlights: ["PHA·LHA", "모공 결"], texture: "세럼", tone: "value",
  }),

  // ── 크림 ────────────────────────────────────────────────
  sku({
    id: "cr1", image: "/textures/cr1.webp", brand: "에스트라", name: "아토베리어365 크림", category: "크림",
    price: 33000, volume: "80ml",
    forTypes: ["민감성", "건성", "중성"], concerns: ["건조", "붉은기", "민감", "수분부족"],
    ingredientKeys: ["ceramide", "squalane", "allantoin"], freeOf: ["향료", "알코올", "에센셜오일", "파라벤", "인공색소"],
    highlights: ["세라마이드", "장벽 케어", "저자극"], texture: "크림", tone: "gentle",
  }),
  sku({
    id: "cr2", image: "/textures/cr2.webp", brand: "일리윤", name: "세라마이드 아토 집중 크림", category: "크림",
    price: 21900, volume: "230ml",
    forTypes: ["건성", "민감성", "중성"], concerns: ["건조", "수분부족"],
    ingredientKeys: ["ceramide", "madecassoside", "glycerin"], freeOf: ["향료", "파라벤", "인공색소", "광물성오일"],
    highlights: ["세라마이드", "대용량"], texture: "크림", tone: "value",
  }),
  sku({
    id: "cr3", image: "/textures/cr3.webp", brand: "닥터지", name: "레드 블레미쉬 클리어 수딩크림 EX", category: "크림",
    price: 38000, volume: "70ml",
    forTypes: ["복합성", "민감성", "지성"], concerns: ["붉은기", "트러블", "수분부족"],
    ingredientKeys: ["cica_complex", "panthenol", "niacinamide"], freeOf: ["에센셜오일", "인공색소"],
    highlights: ["시카", "산뜻 수분"], texture: "젤크림", tone: "safe",
  }),

  // ── 선크림 ──────────────────────────────────────────────
  sku({
    id: "su1", image: "/textures/su1.webp", brand: "라운드랩", name: "자작나무 수분 선크림", category: "선크림",
    price: 25000, volume: "50ml",
    forTypes: ["지성", "복합성", "건성", "중성"], concerns: ["유분", "건조", "수분부족"],
    ingredientKeys: ["birch", "niacinamide", "hyaluronic"], freeOf: ["인공색소"],
    highlights: ["SPF50+ PA++++", "촉촉", "백탁 적음"], texture: "로션", tone: "safe",
  }),
  sku({
    id: "su2", image: "/textures/su2.webp", brand: "닥터지", name: "그린 마일드 업 선 플러스", category: "선크림",
    price: 29000, volume: "50ml",
    forTypes: ["민감성", "복합성", "중성"], concerns: ["붉은기", "민감"],
    ingredientKeys: ["zinc", "cica_complex", "houttuynia"], freeOf: ["향료", "파라벤"],
    highlights: ["SPF50+ PA++++", "시카", "톤업"], texture: "로션", tone: "gentle",
  }),
  sku({
    id: "su3", image: "/textures/su3.webp", brand: "조선미녀", name: "산들쑥 선스틱", category: "선크림",
    price: 18000, volume: "18g",
    forTypes: ["지성", "복합성"], concerns: ["유분", "트러블"],
    ingredientKeys: ["mugwort", "greentea", "glycerin"], freeOf: [],
    highlights: ["스틱형", "산뜻", "덧바르기"], texture: "스틱", tone: "value",
  }),

  // ── 마스크팩 ────────────────────────────────────────────
  sku({
    id: "mk1", image: "/textures/mk1.webp", brand: "메디힐", name: "티트리 에센셜 마스크 진정 수분", category: "마스크팩",
    price: 2000, volume: "1매",
    forTypes: ["지성", "복합성", "민감성"], concerns: ["트러블", "붉은기", "유분"],
    ingredientKeys: ["panthenol", "allantoin", "glycerin"], freeOf: [],
    highlights: ["티트리", "데일리팩"], texture: "시트", tone: "value",
  }),
  sku({
    id: "mk2", image: "/textures/mk2.webp", brand: "아비브", name: "껌딱지 시트 마스크 어성초 스티커", category: "마스크팩",
    price: 4000, volume: "1매",
    forTypes: ["민감성", "복합성", "건성"], concerns: ["붉은기", "민감", "수분부족"],
    ingredientKeys: ["houttuynia", "panthenol", "hyaluronic"], freeOf: ["알코올"],
    highlights: ["어성초", "밀착 시트"], texture: "시트", tone: "gentle",
  }),

  // ── 아이크림 ────────────────────────────────────────────
  sku({
    id: "ey1", image: "/textures/ey1.webp", brand: "에스트라", name: "리제덤365 레티노이드 아이세럼", category: "아이크림",
    price: 35000, volume: "15ml",
    forTypes: ["건성", "중성", "복합성"], concerns: ["탄력", "건조", "칙칙함"],
    ingredientKeys: ["peptide", "niacinamide", "adenosine"], freeOf: ["향료"],
    highlights: ["펩타이드", "탄력 결"], texture: "세럼", tone: "safe",
  }),
  sku({
    id: "ey2", image: "/textures/ey2.webp", brand: "구달", name: "청귤 비타C 잡티케어 아이크림", category: "아이크림",
    price: 24000, volume: "30ml",
    forTypes: ["복합성", "중성", "지성"], concerns: ["칙칙함", "잡티", "수분부족"],
    ingredientKeys: ["vitc_derivative", "niacinamide", "adenosine"], freeOf: [],
    highlights: ["비타민C", "눈가 톤"], texture: "크림", tone: "value",
  }),
];
