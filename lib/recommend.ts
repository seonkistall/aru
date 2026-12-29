import { CONCERN_ROLES, SKUS, type Avoid, type Category, type Concern, type SkinType, type Sku } from "./skus";
import { INGREDIENTS, ingredientNames, rolesFor, type IngredientRole } from "./ingredients";
import type { FeelAnswers } from "./texture-type";
import { getLang, t } from "./i18n/core";

export type Survey = {
  type: SkinType;
  concerns: Concern[];
  budget: number;
  avoid: Avoid[];
  category: Category;
  /** The three feel answers behind `type`. Absent on a survey saved before the quiz asked them. */
  feel?: FeelAnswers;
  /** When the test was finished, so an older tab does not save over a newer result. Absent
   *  on a survey from before this was kept, which counts as older than any other. */
  at?: number;
  /** When the product kind or the price limit was last changed on /report. */
  edited?: number;
  /** The scan hint these answers were given with (see /survey), "" for none. */
  hintFor?: string;
};

/**
 * Whether a value restored from a device store can actually be handed to `recommend`.
 *
 * `/report` and `/care` both rebuild the report from `sessionStorage["gyeol_survey"]`,
 * and on a fresh tab from `aru_last_result`, inside a `try { JSON.parse } catch { return
 * null }`. The catch only covers the PARSE: a value that parses to the wrong shape went
 * straight to `recommend`, which reads `survey.concerns`, `survey.avoid`, `survey.budget`,
 * `survey.type` and `survey.category` without checking any of them. Eight of the ten wrong
 * shapes in `tests/survey-shape.test.ts` throw there, inside a mount effect, so
 * `app/error.tsx` replaces the page — taking every `/api/out` link on `/report` and every
 * merchant button on `/care`, which is the whole of the paying path. Guarded at the read,
 * as `lib/scan-history.ts` and `lib/store.ts` are, so the next write repairs the key.
 *
 * Structural only, deliberately: each field is checked for the shape the code indexes
 * with, not for membership of `SkinType` / `Concern` / `Category`. A survey naming a
 * category this build no longer ships is still a usable survey — `recommend` returns zero
 * picks and `/report` renders its no-picks branch — and an enum check would send that user
 * back to the survey for nothing.
 */
export function isSurvey(value: unknown): value is Survey {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const survey = value as Record<string, unknown>;
  return (
    typeof survey.type === "string" &&
    typeof survey.category === "string" &&
    Number.isFinite(survey.budget) &&
    Array.isArray(survey.concerns) &&
    Array.isArray(survey.avoid)
  );
}

// An ingredient tag surfaced on the card: the ingredient and why it's here
// (which of the user's concerns its role addresses), so the match reads as
// "chosen for you", not generic. `forConcern` is undefined for a base benefit.
export type IngredientTag = { name: string; role: string; forConcern?: Concern };

export type ScanReads = {
  oil: number;
  redness: number;
  pores: number;
  confidence?: number;
  retakeRecommended?: boolean;
  source?: string;
  /** When the photo was taken. */
  ts?: number;
} | null;

/** A photo describes the day it was taken on, so a day later it is left out of new answers.
 *  The result it was saved with keeps it. */
export function scanIsRecent(scan: NonNullable<ScanReads>, now: number): boolean {
  // Either way: a photo dated days ahead was taken while the device's clock was wrong.
  return scan.ts === undefined || Math.abs(now - scan.ts) < 86_400_000;
}

export type Recommendation = {
  sku: Sku;
  toneLabel: string;
  reason: string;
  matchedIngredients: string[];
  matchedConcerns: Concern[];
  /** Those of them that the photo showed. */
  fromCamera: Concern[];
  ingredientTags: IngredientTag[];
  avoidedClear: boolean;
  watchOut?: string;
};

export type RoutineStep = {
  id: string;
  title: string;
  body: string;
  category: Category;
  heroSku?: Sku;
  heroNote?: string; // the hero product's specific ingredients, tied to the step
  why: string;
  cadence?: string;
};

export type Routine = { am: RoutineStep[]; pm: RoutineStep[] };

export type RecoResult = {
  picks: Recommendation[];
  routine: Routine;
  relaxed: null | "budget" | "avoid" | "both";
  scanApplied: boolean;
  note?: string;
};

const TONE_LABEL: Record<Sku["tone"], string> = {
  safe: "기본 추천",
  value: "예산 맞춤",
  gentle: "순한 선택",
};

// Prohibited/risky cosmetic-advertising expressions, Korean. The three verbs
// added 2026-09-27 (감소 / 예방 / 억제) close the gap the cycle 46 review found:
// the list banned 개선 and 완화 but not 감소, so "피지를 감소시켜요" passed this
// gate AND lib/claim-filter.ts's. They are the direct Korean counterparts of the
// reduce / prevent / control entries added to BANNED_BY_LANG.en in the same pass.
// INFERENCE, not a reading of the statute: the primary sources (화장품법 시행규칙
// 별표 5, MFDS guidance on 화장품 표시·광고) are not reachable from this
// container — every law.go.kr / mfds.go.kr / easylaw.go.kr / kcia.or.kr host
// answers `curl: (56) CONNECT tunnel failed, response 403`, recorded in the
// cycle 47 entry of docs/AUTOPILOT.md. What the additions rest on is this list's
// own internal logic (a verb claiming to change a condition is the same concept
// class as 개선 and 완화, which are already here) and the asymmetry
// lib/claim-filter.ts's header states: a false positive costs one pre-approved
// template. Whether each word is prohibited under Korean cosmetics advertising
// rules is a legal question for the owner's counsel, not settled here.
// Measured, not assumed: on this tree the ONLY occurrences of 감소 / 예방 / 억제
// under lib/ and app/ are this list and the two comments describing it —
// `grep -rn "감소\|예방\|억제" lib/ app/ | grep -v "^lib/recommend.ts:"` returns
// the one line in lib/claim-filter.ts and nothing else. No shipped string, in any
// dictionary or template, starts failing. The wider sweep is in the cycle 47
// entry: 100 reason templates and 95 heroNotes across five languages, 0 rejected.
const BANNED = [
  "미백",
  "주름개선",
  "주름 개선",
  "개선",
  "완화",
  "치료",
  "재생",
  "항노화",
  "리프팅",
  "피부과",
  "트러블 제거",
  "여드름 치료",
  "흉터 제거",
  "제거",
  "효능",
  "효과",
  "감소",
  "예방",
  "억제",
];

export function efficacyClean(text: string): { ok: boolean; flagged: string[] } {
  const flagged = BANNED.filter((word) => text.includes(word));
  return { ok: flagged.length === 0, flagged };
}

// The ONE rule for "is this reading good enough to act on", exported because /survey
// has to describe the same verdict it will get on /report. It had its own copy with a
// different default — `(scan.confidence ?? 0) < 0.58` — and the two disagreed on exactly
// one input: a reading with no `confidence` at all. There, /survey showed the honest
// "촬영 조건이 충분하지 않아" hint while this function applied the scan anyway, so the
// picks the next screen produced opened "카메라에서 확인한 피부 특징과 …" for a photo
// the previous screen had just called unusable.
//
// `?? 0.7` is the default kept, and this function is where it lives, because this is
// what decides the picks: a hint that contradicts the recommendation is the defect, not
// the recommendation. The only writer of the store sets `confidence` unconditionally
// (`app/scan/use-capture-analysis.ts`), so the absent case is reachable only from an
// older build's record or a hand-edited store — which is why the fix is to agree rather
// than to change what a real reading produces.
export function shouldApplyScan(scan: ScanReads): scan is NonNullable<ScanReads> {
  return Boolean(scan && !scan.retakeRecommended && (scan.confidence ?? 0.7) >= 0.58);
}

/** The concerns a usable reading flags, in this order. /survey's scan hint and its
 * "already absorbed" marker are built from the same list (`app/survey/page.tsx`,
 * `lib/resume-last-result.ts`), so the three cannot disagree about a reading. */
export function scanSignalConcerns(scan: ScanReads): Concern[] {
  if (!shouldApplyScan(scan)) return [];
  const concerns: Concern[] = [];
  if (scan.oil >= 2) concerns.push("유분");
  if (scan.redness >= 1) concerns.push("붉은기");
  if (scan.pores >= 1) concerns.push("모공");
  return concerns;
}

function effectiveConcerns(survey: Survey, scan: ScanReads): Concern[] {
  return [...new Set<Concern>([...survey.concerns, ...scanSignalConcerns(scan)])];
}

function skuRoles(sku: Sku): Set<string> {
  const set = new Set<string>();
  for (const key of sku.ingredientKeys) for (const role of INGREDIENTS[key]?.roles ?? []) set.add(role);
  return set;
}

function scoreSku(sku: Sku, survey: Survey, concerns: Concern[]): number {
  let score = 0;
  if (sku.forTypes.includes(survey.type)) score += 3;
  const roles = skuRoles(sku);
  for (const concern of concerns) {
    if (sku.concerns.includes(concern)) score += 2;
    // Ingredient-aware: reward products whose ACTUAL ingredients carry a role
    // that addresses the concern — this is what makes the pick feel deliberate.
    if (CONCERN_ROLES[concern]?.some((role) => roles.has(role))) score += 1.2;
  }
  if (survey.avoid.every((avoid) => sku.freeOf.includes(avoid))) score += 1.5;
  if (sku.category === survey.category) score += 2;
  return score;
}

// Up to 3 key-ingredient tags, prioritising ingredients whose role addresses one
// of the user's concerns (so the tag reads "여기 있는 이유").
function ingredientTagsFor(sku: Sku, concerns: Concern[]): IngredientTag[] {
  const tags: IngredientTag[] = [];
  for (const key of sku.ingredientKeys) {
    const ing = INGREDIENTS[key];
    if (!ing) continue;
    const hitConcern = concerns.find((concern) => CONCERN_ROLES[concern]?.some((role) => ing.roles.includes(role as never)));
    tags.push({ name: ing.name, role: ing.roles[0] ?? "", forConcern: hitConcern });
  }
  // Concern-matching tags first, then the rest; cap at 3.
  return tags.sort((a, b) => Number(Boolean(b.forConcern)) - Number(Boolean(a.forConcern))).slice(0, 3);
}

/** The quiz sets no price limit; one appears when the visitor picks it on the products
 *  screen. A sentence about a budget nobody gave would be false, so none is written. */
export const NO_BUDGET_LIMIT = 999999;

export function budgetLabel(won: number): string {
  if (won >= NO_BUDGET_LIMIT) return t("가격 상관없음");
  if (won >= 50000) return t("5만원 이상");
  // A chip stores the dearest price it lets through (19000 for "2만원 미만"). It is worded as
  // the limit it is: as a band, "₩30,000s" sat above products under ₩10,000 that "fit" it.
  return t("{n}만원 미만", { n: Math.max(1, Math.floor(won / 10000) + 1) });
}

// English writes these words in lower case inside a sentence; the other languages have none.
export const inline = (key: string) => (getLang() === "en" ? t(key).toLowerCase() : t(key));

const BETWEEN = { ko: ", ", en: " and ", ja: "、", zh: "、", ar: " و" } as const;
/** At most two, joined the way a sentence in this language joins them. */
const pair = (words: string[]) => words.slice(0, 2).join(BETWEEN[getLang()]);

const COMMA = { ko: ", ", en: ", ", ja: "、", zh: "、", ar: "، " } as const;
/** Any number of words as a list inside a sentence. */
export const listed = (words: string[]) => words.join(COMMA[getLang()]);

/** At most two ingredients, as that sentence names them. English lowers the first letter
 *  only, and not of an acronym: "salicylic acid (BHA)", "LHA". */
const ingredientPair = (names: string[]) =>
  pair(names.map((name) => t(name)).map((word) => (getLang() === "en" && !/^[A-Z0-9]{2}/.test(word) ? word[0].toLowerCase() + word.slice(1) : word)));

/** Sentences one after another. Japanese and Chinese put no space between them. */
export const paragraph = (sentences: string[]) => sentences.join(getLang() === "ja" || getLang() === "zh" ? "" : " ");

/** Whether the catalogue lists this product for the visitor's skin type, or for a concern
 *  they named or the camera saw. */
function fits(sku: Sku, survey: Survey, concerns: Concern[]): boolean {
  return sku.forTypes.includes(survey.type) || concerns.some((concern) => sku.concerns.includes(concern));
}

/**
 * Why this product is on the list, in sentences that are each true of this product: what it
 * was matched on, what is in it, and how it stands against the limits the visitor set. The
 * camera is named only for a concern that came from the camera, and a product that matched
 * nothing says so.
 */
function reasonFor(sku: Sku, survey: Survey, concerns: Concern[], avoidedClear: boolean, relaxed: RecoResult["relaxed"], alone: boolean): string {
  const list = (items: Concern[]) => pair(items.map(inline));
  const said = survey.concerns.filter((concern) => sku.concerns.includes(concern));
  const seen = concerns.filter((concern) => sku.concerns.includes(concern) && !said.includes(concern));

  const base = sku.forTypes.includes(survey.type)
    ? t("{type} 피부에 맞춰 골랐어요.", { type: inline(survey.type) })
    : !alone
      ? t("같은 종류에서 함께 비교해 볼 제품이에요. 내 피부 타입에 맞춘 제품은 아니에요.")
      : relaxed === null
        ? t("고른 조건에 남은 제품이 이것 하나예요. 내 피부 타입에 맞춘 제품은 아니에요.")
        : t("내 피부 타입에 맞춘 제품은 아니에요.");
  const parts: string[] = [];
  if (said.length) parts.push(t("{concerns} 고민에 맞춰 골랐어요.", { concerns: list(said) }));
  if (seen.length) {
    parts.push(
      said.length
        ? t("카메라에서 본 {concerns}도 함께 살펴봤어요.", { concerns: list(seen) })
        : t("카메라에서 본 {concerns}에 맞춰 골랐어요.", { concerns: list(seen) })
    );
  }
  if (!parts.length) parts.push(base);

  const ingredients = ingredientPair(sku.keyIngredients);
  if (ingredients) parts.push(t("{ingredients} 성분이 담겨 있어요.", { ingredients }));
  if (survey.budget < NO_BUDGET_LIMIT) parts.push(relaxed === "budget" || relaxed === "both" ? t("고른 가격대보다는 비싼 제품이에요.") : t("고른 가격대에도 맞아요."));
  // What was done, and where to check it. `freeOf` is a note in the catalogue: nobody read
  // this product's label for this visitor.
  if (avoidedClear && survey.avoid.length) parts.push(t("피하고 싶은 성분을 빼고 골랐어요. 구매 전 전성분을 확인해 주세요."));

  const reason = paragraph(parts);
  return efficacyClean(reason).ok ? reason : base;
}

function toRec(sku: Sku, survey: Survey, concerns: Concern[], seen: Concern[], relaxed: RecoResult["relaxed"], alone: boolean): Recommendation {
  const avoidedClear = survey.avoid.every((avoid) => sku.freeOf.includes(avoid));
  return {
    sku,
    toneLabel: TONE_LABEL[sku.tone],
    reason: reasonFor(sku, survey, concerns, avoidedClear, relaxed, alone),
    matchedIngredients: sku.keyIngredients.slice(0, 2),
    matchedConcerns: concerns.filter((concern) => sku.concerns.includes(concern)),
    fromCamera: seen.filter((concern) => sku.concerns.includes(concern)),
    ingredientTags: ingredientTagsFor(sku, concerns),
    avoidedClear,
    watchOut: avoidedClear ? undefined : t("선택한 제외 성분 조건을 모두 만족하지 않을 수 있어요. 구매 전 전성분을 확인해 주세요."),
  };
}

function diversify(sorted: Sku[]): Sku[] {
  const picks: Sku[] = [];
  const tonesSeen = new Set<string>();
  const brandsSeen = new Set<string>();

  for (const sku of sorted) {
    if (picks.length >= 3) break;
    if (tonesSeen.has(sku.tone) || brandsSeen.has(sku.brand)) continue;
    picks.push(sku);
    tonesSeen.add(sku.tone);
    brandsSeen.add(sku.brand);
  }

  for (const sku of sorted) {
    if (picks.length >= 3) break;
    if (!picks.includes(sku)) picks.push(sku);
  }

  return picks;
}

function routineFor(survey: Survey, concerns: Concern[], picks: Recommendation[], scan: ScanReads, scanApplied: boolean, budgetRelaxed: boolean): Routine {
  const reads = scanApplied && scan ? scan : null;
  const scanOil = reads !== null && reads.oil >= 2;
  const scanRedness = reads !== null && reads.redness >= 2;
  const scanPores = reads !== null && reads.pores >= 1;
  const saidOil = survey.concerns.includes("유분");
  const saidRedness = survey.concerns.includes("붉은기");
  const hasOil = scanOil || saidOil || survey.type === "지성" || survey.type === "복합성";
  const hasRedness = scanRedness || saidRedness || survey.type === "민감성";
  const hasPores = scanPores || survey.concerns.includes("모공");
  const dry = survey.concerns.includes("건조") || survey.type === "건성";
  // Categories that already own a dedicated step (클렌저→am-/pm-cleanse, 선크림→am-protect,
  // 크림→pm-seal, 마스크팩→pm-mask, 아이크림→pm-eye).
  // The am-/pm-hydrate steps borrow survey.category; when it is one of these, the
  // hydrate step must NOT claim the product, or the sunscreen/cream lands on a
  // "수분" step (mislabeled) and the real sun/seal step shows nothing. Nor may its reason
  // speak of one: the visitor reads "within your price range" under a step without a product.
  const dedicatedCategories = new Set<Category>(["클렌저", "선크림", "크림", "마스크팩", "아이크림"]);
  const hydrateHasProduct = !dedicatedCategories.has(survey.category);
  const budgetText = inline(budgetLabel(survey.budget));
  const matchedTo =
    survey.budget >= NO_BUDGET_LIMIT || !hydrateHasProduct
      ? t("답변이 {type} 피부에 가까워서 고른 단계예요.", { type: inline(survey.type) })
      : t("고른 가격대({budget})와 {type} 피부에 가까운 답변을 함께 보고 고른 단계예요.", { budget: budgetText, type: inline(survey.type) });

  const am: RoutineStep[] = [
    {
      id: "am-cleanse",
      category: "클렌저",
      title: hasRedness ? t("미지근한 물로 부드럽게 씻기") : hasOil ? t("가볍고 산뜻하게 씻기") : t("피부가 당기지 않게 씻기"),
      body: hasRedness
        ? t("문지르는 시간을 줄이고, 미지근한 물로 짧게 세안하는 편이 좋아요.")
        : hasOil
          ? t("아침에는 과하게 뽀득한 마무리보다 산뜻한 세안을 권장해요.")
          : t("세안 후 당김이 적은 제품을 먼저 보는 흐름이 좋아요."),
      why: scanRedness
        ? t("카메라에서 볼 쪽 붉은기가 보여 아침은 자극이 덜한 순서로 정리했어요.")
        : saidRedness
          ? t("붉은기가 고민이라고 답해서 아침 세안을 부드럽게 잡았어요.")
          : scanOil
            ? t("카메라에서 T존 번들거림이 보여 가벼운 세안부터 시작해요.")
            : saidOil
              ? t("유분이 고민이라고 답해서 아침을 산뜻하게 시작해요.")
              : t("답변이 {type} 피부에 가까워서 순한 세안부터 순서를 잡았어요.", { type: inline(survey.type) }),
    },
    {
      id: "am-hydrate",
      category: survey.category,
      title: hasRedness ? t("순한 수분층 만들기") : hasOil ? t("수분은 얇게, 가벼운 제형으로") : t("수분감을 얇게 채우기"),
      body: hasRedness
        ? t("향이 강한 제품보다 순한 수분 제품부터 얇게 맞춰보세요.")
        : hasOil
          ? t("아침에는 무거운 마무리보다 가벼운 수분 한 겹이면 충분해요.")
          : t("가벼운 수분 단계를 아침 루틴의 중심에 두는 흐름이에요."),
      why: scanRedness
        ? t("카메라에서 붉은기가 보여 순한 선택부터 살펴보도록 구성했어요.")
        : scanOil
          ? t("카메라에서 확인한 T존 유분을 참고해 아침 제형은 가볍게 정리했어요.")
          : saidRedness
            ? t("붉은기가 고민이라고 답해서 순한 수분 제품을 가운데 뒀어요.")
            : saidOil
              ? t("유분 고민 답변에 맞춰 아침에는 가벼운 제형을 골랐어요.")
              : survey.budget >= NO_BUDGET_LIMIT || budgetRelaxed || !hydrateHasProduct
                // The picks are over budget when it was relaxed to fill the category, and
                // attach() puts picks[0] on this step, so "within your budget" would be
                // false here, the claim reasonFor() already refuses to make.
                ? matchedTo
                : t("고른 가격대({budget}) 안에서 매일 쓰기 부담 없는 제품으로 맞췄어요.", { budget: budgetText }),
    },
    {
      id: "am-protect",
      category: "선크림",
      title: hasRedness ? t("선케어는 오늘 아침의 핵심") : t("낮에는 선케어로 마무리"),
      body: scanRedness
        ? t("붉은기가 보이는 날일수록 외출 전 자외선 차단을 더 꼼꼼히 챙기는 편이 좋아요.")
        : saidRedness
          ? t("붉은기 고민이 있을수록 낮 자외선 차단을 더 꼼꼼히 챙기는 편이 좋아요.")
          : t("피부 컨디션과 관계없이 낮 루틴은 자외선 차단제를 마지막 단계로 두는 편이 좋아요."),
      why: scanRedness
        ? t("카메라에서 붉은기가 보여 아침 선케어를 먼저 챙겼어요.")
        : saidRedness
          ? t("붉은기 고민을 답해주셔서 아침 선케어를 강조했어요.")
          : t("계절과 상관없이 낮의 마지막 단계는 선케어로 두는 걸 권해요."),
      cadence: t("매일"),
    },
  ];

  const pm: RoutineStep[] = [
    {
      id: "pm-cleanse",
      category: "클렌저",
      title: hasOil ? t("저녁 세안은 조금 더 꼼꼼하게") : hasRedness ? t("저녁에도 부드럽게 씻기") : t("하루를 씻어내는 저녁 세안"),
      body: hasOil
        ? t("하루 동안 쌓인 유분과 자외선 차단제를 저녁에 충분히 씻어내는 게 좋아요.")
        : hasRedness
          ? t("이중 세안이 필요 없는 날은 순한 세안 한 번으로 충분해요.")
          : t("선크림이나 메이크업을 썼다면 저녁에 씻어내고 자는 흐름을 권해요."),
      // The title and body take the thorough branch on the skin type alone (hasOil). The
      // why used to follow it only for scanOil / saidOil, so a 지성 or 복합성 visitor with
      // redness read "cleanse more thoroughly" beside "the evening cleanse stays gentle",
      // which explains a body that is not shown.
      why: scanOil
        ? t("카메라에서 유분이 뚜렷하게 보여 저녁 세안을 조금 더 꼼꼼하게 잡았어요.")
        : saidOil
          ? t("유분 고민 답변에 맞춰 저녁 세안에 비중을 뒀어요.")
          : hasOil
            ? t("하루 마무리 세안은 피부 타입과 상관없이 기본이 되는 단계예요.")
            : scanRedness
              ? t("붉은기 신호가 있어서 저녁에도 부드러운 세안을 권해요.")
              : saidRedness
                ? t("붉은기가 고민이라고 답해서 저녁 세안도 순하게 잡았어요.")
                : t("하루 마무리 세안은 피부 타입과 상관없이 기본이 되는 단계예요."),
    },
    ...(hasPores
      ? [
          {
            id: "pm-texture",
            category: "세럼" as Category,
            title: t("피부결 돌보기는 저녁에 나눠서"),
            body: hasRedness
              ? t("붉은기가 신경 쓰이는 날은 건너뛰고, 컨디션 좋은 저녁에만 가볍게 써보세요.")
              : t("결 케어 제품은 매일보다 저녁에만, 간격을 두고 쓰는 편이 부담이 적어요."),
            why: scanPores
              ? t("카메라에서 볼 쪽 피부결이 보여 저녁 결 케어 단계를 넣었어요.")
              : t("모공 고민을 답해주셔서 저녁 결 케어 단계를 넣었어요."),
            cadence: t("주 2-3회"),
          },
        ]
      : []),
    {
      id: "pm-hydrate",
      category: survey.category,
      title: hasRedness ? t("순한 수분으로 하루 마무리") : t("수분을 채우고 하루 마무리"),
      body: hasRedness
        ? t("저녁에는 순한 수분 제품을 얇게 두 번 나눠 발라도 좋아요.")
        : t("세안 직후 물기가 마르기 전에 수분 단계를 이어주는 흐름이 좋아요."),
      why: hydrateHasProduct && survey.avoid.length && picks.some((pick) => pick.avoidedClear)
        ? t("피하고 싶다고 답한 성분이 없는 제품을 우선 살펴봤어요.")
        : matchedTo,
    },
    // Neither belongs on the hydration steps, which read as "every morning and evening, all
    // over the face".
    ...(survey.category === "마스크팩"
      ? [
          {
            id: "pm-mask",
            category: "마스크팩" as Category,
            title: t("시간 있는 날은 시트 마스크"),
            body: t("수분 단계 뒤에 한 장 붙이고, 떼어 낸 뒤 남은 에센스는 가볍게 두드려 주세요."),
            why: t("마스크팩을 골라서 저녁에 넣었어요. 매일 하지 않아도 돼요."),
            cadence: t("주 1-2회"),
          },
        ]
      : []),
    ...(survey.category === "아이크림"
      ? [
          {
            id: "pm-eye",
            category: "아이크림" as Category,
            title: t("눈가는 얇게 한 번 더"),
            body: t("약지로 아주 적은 양을 톡톡 두드려 발라 주세요."),
            why: t("아이크림을 골라서 저녁에 넣었어요."),
          },
        ]
      : []),
    {
      id: "pm-seal",
      category: "크림",
      title: hasOil ? t("마무리는 가볍게 잠그기") : dry ? t("마지막은 크림으로 덮기") : t("크림으로 하루 마무리"),
      body: hasOil
        ? t("번들거림이 고민이면 크림 대신 가벼운 젤 제형을 얇게 발라도 좋아요.")
        : dry
          ? t("수분 단계가 마르기 전에 크림을 얇게 발라 주세요.")
          : t("저녁 마지막 단계는 크림을 얇게 발라 수분을 잠그는 흐름이에요."),
      why: survey.concerns.includes("건조")
        ? t("건조 고민을 답해주셔서 밤 마무리 단계를 챙겼어요.")
        : scanOil
          ? t("카메라에서 확인한 유분을 참고해 밤 마무리도 가벼운 제형으로 정리했어요.")
          : saidOil
            ? t("유분 고민 답변에 맞춰 밤 마무리도 가볍게 잡았어요.")
            : t("{type} 피부에 가까운 답변에 맞춰 밤 마무리 단계를 잡았어요.", { type: inline(survey.type) }),
    },
  ];

  const attach = (steps: RoutineStep[]): RoutineStep[] => {
    const seen = new Set<string>();
    return steps.map((step) => {
      const isHydrate = step.id === "am-hydrate" || step.id === "pm-hydrate";
      // pm-texture is interval-use guidance; attaching a daily product there
      // would contradict its own cadence, so it stays product-free.
      const hero =
        step.id === "pm-texture" || (isHydrate && !hydrateHasProduct)
          ? undefined
          : picks.find((pick) => pick.sku.category === step.category)?.sku;
      if (!hero || seen.has(hero.id)) return step;
      seen.add(hero.id);
      // Tie the step to the hero product's actual ingredients (from the catalog),
      // so the routine reads product-specific rather than a template.
      const ingredients = ingredientPair(hero.keyIngredients);
      const rawNote = ingredients ? t("{ingredients} 성분이 담겨 있어요.", { ingredients }) : undefined;
      // Runtime compliance guard (like reasonFor): drop the note if a future
      // ingredient name ever trips efficacyClean, so nothing leaks to the UI.
      const heroNote = rawNote && efficacyClean(rawNote).ok ? rawNote : undefined;
      // The gel line is for someone still choosing; under a cream it argued with the product.
      const body = step.id === "pm-seal" && hasOil && hero.texture === "크림" ? t("크림은 빼지 말고 양만 반으로 줄여 보세요.") : step.body;
      return { ...step, body, heroSku: hero, heroNote };
    });
  };

  return { am: attach(am), pm: attach(pm) };
}

/** Kinds that stay on the skin, so a place on the face can be pointed at with one. */
const LEAVE_ON: Category[] = ["토너", "에센스", "세럼", "크림"];

/**
 * One product to start with for the concern a photo showed, across the kinds that stay on.
 *
 * It is shown right under the photo, before the questions when there are no answers yet. The
 * skin type is then unknown, so none is assumed. `role` is the kind of ingredient that screen
 * says it looks at first: products with one come first and the reason names it, then the one
 * the catalogue lists the concern first for, then the one meant for more skin types. With
 * answers, the type, the avoided ingredients and the price limit count as they do in
 * `recommend`, and nothing is stretched to fill the place: no match, no product. The concerns
 * in the answers play no part here, so the reason does not name them.
 */
export function pickForConcern(concern: Concern, survey: Survey | null, role: IngredientRole): Recommendation | null {
  const asked: Survey = { ...(survey ?? { type: "중성", budget: NO_BUDGET_LIMIT, avoid: [], category: "세럼" }), concerns: [] };
  const suits = (sku: Sku) => (survey ? Number(sku.forTypes.includes(survey.type)) : 0);
  const has = (key: string) => Number(rolesFor([key]).includes(role));
  const helps = (sku: Sku) => Number(sku.ingredientKeys.some(has));
  const [first] = SKUS.filter(
    (sku) => LEAVE_ON.includes(sku.category) && sku.concerns.includes(concern) && sku.price <= asked.budget && asked.avoid.every((avoid) => sku.freeOf.includes(avoid)),
  ).sort((a, b) => suits(b) - suits(a) || helps(b) - helps(a) || a.concerns.indexOf(concern) - b.concerns.indexOf(concern) || b.forTypes.length - a.forTypes.length || a.price - b.price);
  if (!first) return null;
  const keyIngredients = ingredientNames([...first.ingredientKeys].sort((a, b) => has(b) - has(a)));
  return toRec({ ...first, keyIngredients }, asked, [concern], [concern], null, false);
}

export function recommend(survey: Survey, scan: ScanReads = null): RecoResult {
  const scanApplied = shouldApplyScan(scan);
  const concerns = effectiveConcerns(survey, scan);
  const inCategory = SKUS.filter((sku) => sku.category === survey.category);

  const passes = (sku: Sku, useBudget: boolean, useAvoid: boolean) =>
    (!useBudget || sku.price <= survey.budget) &&
    (!useAvoid || survey.avoid.every((avoid) => sku.freeOf.includes(avoid)));

  // Score in tenths, so the price tie-break can actually run. Every weight in
  // `scoreSku` is a multiple of 0.1 and so is the exact score, but the additions are
  // not, and the order they arrive in depends on which concerns each SKU declares: for
  // a 지성 / 세럼 survey with 모공·블랙헤드·붉은기, sr1 and sr4 both score 14.1 and come out
  // as 14.1 and 14.099999999999998. That difference of 1.78e-15 is truthy, so `||` never
  // reached `a.price - b.price` and the 32,000원 serum outranked the equally-scored
  // 24,800원 one. Rounding to tenths is exact rather than tolerant: the smallest real
  // gap between two scores is 0.1, fourteen orders of magnitude above the error.
  const tenths = (sku: Sku) => Math.round(scoreSku(sku, survey, concerns) * 10);

  const rank = (list: Sku[]) => [...list].sort((a, b) => tenths(b) - tenths(a) || a.price - b.price);

  let relaxed: RecoResult["relaxed"] = null;
  let pool = inCategory.filter((sku) => passes(sku, true, true));

  // The price gives way before the avoid list does. Someone may avoid an ingredient because
  // their skin reacts to it, and a dearer product without it used to be passed over for a
  // cheaper one that has it.
  if (pool.length === 0) {
    pool = inCategory.filter((sku) => passes(sku, false, true));
    if (pool.length) relaxed = "budget";
  }

  if (pool.length === 0) {
    pool = inCategory.filter((sku) => passes(sku, true, false));
    if (pool.length) relaxed = "avoid";
  }

  if (pool.length === 0) {
    // Neither budget-only nor avoid-only could be satisfied: fall back to the
    // whole category and disclose that BOTH constraints were stretched (else
    // the report would claim the budget was honored over over-budget picks).
    pool = inCategory;
    if (pool.length) relaxed = "both";
  }

  const budgetRelaxed = relaxed === "budget" || relaxed === "both";
  // A category holds two to four products, so without this every type was shown the same
  // ones. One that is listed for neither the type nor a concern stays only when nothing
  // else is left, and its reason then says it is not a match.
  const matching = pool.filter((sku) => fits(sku, survey, concerns));
  const chosen = diversify(rank(matching.length ? matching : pool));
  const picks = chosen.map((sku) => toRec(sku, survey, concerns, scanSignalConcerns(scan), relaxed, chosen.length === 1));
  // Compose the note from every applicable signal — a low-confidence scan must
  // NOT suppress the budget/avoid relaxation disclosure (they can co-occur).
  const noteParts: string[] = [];
  if (!scanApplied && scan) {
    noteParts.push(t("사진이 충분히 선명하지 않아서 내 답변을 중심으로 골랐어요."));
  }
  if (relaxed === "budget" || relaxed === "both") {
    noteParts.push(
      relaxed === "budget" && survey.avoid.length
        ? t("고른 가격대에는 제외 성분이 없는 것으로 확인된 제품이 없어서, 더 비싼 제품을 보여드려요.")
        : t("고른 가격대에는 이 종류의 제품이 없어서, 더 비싼 제품을 보여드려요."),
    );
  }
  if (relaxed === "avoid" || relaxed === "both") {
    noteParts.push(t("선택한 제외 성분을 모두 뺀 것으로 확인된 제품이 없어요. 아래 제품에는 들어 있을 수 있으니 구매 전 전성분을 확인해 주세요."));
  }
  const note = noteParts.length ? paragraph(noteParts) : undefined;

  return { picks, routine: routineFor(survey, concerns, picks, scan, scanApplied, budgetRelaxed), relaxed, scanApplied, note };
}
