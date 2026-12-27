import { afterEach, describe, expect, it } from "vitest";
import { budgetLabel, efficacyClean, recommend, type Survey } from "@/lib/recommend";
import "@/lib/i18n/all";
import { LANGS, setCurrentLang } from "@/lib/i18n/core";
import { BUDGETS, CATEGORIES, offeredBudget } from "@/lib/survey-start";
import { SKUS, type Avoid, type Concern, type SkinType } from "@/lib/skus";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { axesOf, textureType, type FeelAnswers } from "@/lib/texture-type";

/**
 * Cycle 127 read every sentence the products and the routine can show against what the code
 * had actually looked at. Each block is one that said more than that.
 */
const TYPES: SkinType[] = ["지성", "건성", "복합성", "민감성", "중성"];
const AVOIDS: Avoid[][] = [[], ["향료"], ["알코올"], ["인공색소"], ["향료", "실리콘"]];
const CONCERNS: Concern[][] = [[], ["유분"], ["붉은기"], ["건조"]];
const NO_LIMIT = 999999;

function* surveys(budgets: readonly number[] = [NO_LIMIT]): Generator<Survey> {
  for (const type of TYPES)
    for (const category of CATEGORIES)
      for (const concerns of CONCERNS)
        for (const avoid of AVOIDS) for (const budget of budgets) yield { type, category, concerns, avoid, budget };
}
const steps = (survey: Survey, scan: Parameters<typeof recommend>[1] = null) => {
  const { routine } = recommend(survey, scan);
  return [...routine.am, ...routine.pm];
};

afterEach(() => setCurrentLang("ko"));

describe("the avoid list", () => {
  // `freeOf` is a note in the catalogue, not a label anyone read for this visitor.
  it("says what was left out and asks for a look at the label, and cites no product information", () => {
    let said = 0;
    for (const survey of surveys()) {
      if (!survey.avoid.length) continue;
      for (const pick of recommend(survey, null).picks) {
        expect(pick.reason).not.toContain("제품 정보에");
        if (!pick.avoidedClear) continue;
        said += 1;
        expect(pick.reason).toContain("피하고 싶은 성분을 빼고 골랐어요. 구매 전 전성분을 확인해 주세요.");
      }
    }
    expect(said).toBeGreaterThan(0);
  });
});

describe("the price chips", () => {
  it("are limits, and each one leaves something out", () => {
    const dearest = Math.max(...SKUS.map((sku) => sku.price));
    for (const { label, won } of BUDGETS) {
      expect(budgetLabel(won)).toBe(label);
      if (won === NO_LIMIT) continue;
      expect(label).toMatch(/^\d만원 미만$/);
      const limit = Number(label[0]) * 10000;
      expect(SKUS.filter((sku) => sku.price <= won)).toEqual(SKUS.filter((sku) => sku.price < limit));
      expect(dearest, `${label} filters nothing`).toBeGreaterThan(won);
    }
  });

  it("read a limit that is no longer offered as no limit, so one of them is always pressed", () => {
    for (const { won } of BUDGETS) expect(offeredBudget(won)).toBe(won);
    for (const won of [39000, 49000, 30000, 0, Number.NaN]) expect(offeredBudget(won)).toBe(NO_LIMIT);
  });

  it("are said to have nothing in them only when that is so", () => {
    const seen = { kind: 0, avoid: 0 };
    for (const survey of surveys(BUDGETS.map((b) => b.won))) {
      const { note = "", picks } = recommend(survey, null);
      const affordable = SKUS.filter((sku) => sku.category === survey.category && sku.price <= survey.budget);
      const kind = note.includes("고른 가격대에는 이 종류의 제품이 없어서, 더 비싼 제품을 보여드려요.");
      const avoid = note.includes("고른 가격대에는 제외 성분이 없는 것으로 확인된 제품이 없어서, 더 비싼 제품을 보여드려요.");
      if (kind) expect(affordable).toEqual([]);
      if (avoid) expect(affordable.filter((sku) => survey.avoid.every((item) => sku.freeOf.includes(item)))).toEqual([]);
      expect(kind || avoid).toBe(picks.some((pick) => pick.sku.price > survey.budget));
      if (kind || avoid) expect(picks.every((pick) => pick.sku.price > survey.budget)).toBe(true);
      if (kind) seen.kind += 1;
      if (avoid) seen.avoid += 1;
    }
    expect(Math.min(seen.kind, seen.avoid)).toBeGreaterThan(0);
  });
});

describe("a product that is the only one left", () => {
  it("is not called something to compare", () => {
    let alone = 0;
    for (const survey of surveys(BUDGETS.map((b) => b.won))) {
      const { picks, relaxed } = recommend(survey, null);
      for (const { reason } of picks) {
        const unmatched = reason.includes("내 피부 타입에 맞춘 제품은 아니에요.");
        if (!unmatched) continue;
        expect(reason.includes("함께 비교해 볼"), `${survey.type} ${survey.category} ${survey.avoid}`).toBe(picks.length > 1);
        // "What is left with your conditions" is said only when they were all kept.
        expect(reason.includes("고른 조건에 남은 제품이 이것 하나예요.")).toBe(picks.length === 1 && relaxed === null);
        if (picks.length === 1) alone += 1;
      }
    }
    expect(alone).toBeGreaterThan(0);
  });
});

describe("the routine", () => {
  it("puts a sheet mask and an eye cream on a step of their own, in the evening", () => {
    for (const [category, id] of [["마스크팩", "pm-mask"], ["아이크림", "pm-eye"]] as const) {
      for (const survey of surveys()) {
        if (survey.category !== category) continue;
        const { routine, picks } = recommend(survey, null);
        const holding = [...routine.am, ...routine.pm].filter((step) => step.heroSku);
        expect(holding.map((step) => step.id)).toEqual([id]);
        expect(holding[0].heroSku).toBe(picks[0].sku);
        // After the hydration step, before the cream that closes the evening.
        const order = routine.pm.map((step) => step.id);
        expect(order.indexOf(id)).toBe(order.indexOf("pm-hydrate") + 1);
        expect(order.at(-1)).toBe("pm-seal");
      }
    }
    expect(steps({ type: "건성", category: "마스크팩", concerns: [], avoid: [], budget: NO_LIMIT }).find((step) => step.id === "pm-mask")?.cadence).toBe("주 1-2회");
    expect(steps({ type: "건성", category: "세럼", concerns: [], avoid: [], budget: NO_LIMIT }).some((step) => step.id === "pm-mask" || step.id === "pm-eye")).toBe(false);
  });

  it("speaks of the product it chose only on a step that shows one", () => {
    const chosen = ["제품으로 맞췄어요.", "제품을 우선 살펴봤어요.", "고른 가격대("];
    let empty = 0;
    for (const survey of surveys(BUDGETS.map((b) => b.won))) {
      for (const step of steps(survey)) {
        if (step.heroSku || !step.why) continue;
        empty += 1;
        for (const words of chosen) expect(step.why, `${survey.category} ${survey.budget} ${survey.avoid} ${step.id}`).not.toContain(words);
      }
    }
    expect(empty).toBeGreaterThan(0);
  });

  it("does not suggest a gel instead of the cream it is showing", () => {
    let creams = 0;
    for (const survey of surveys()) {
      const seal = steps(survey).find((step) => step.id === "pm-seal");
      if (!seal?.heroSku || seal.heroSku.texture !== "크림") continue;
      creams += 1;
      expect(seal.body, `${survey.type} ${seal.heroSku.id}`).not.toContain("크림 대신");
    }
    expect(creams).toBeGreaterThan(0);
  });

  it("does not date a camera reading, which can be weeks old when the result is reopened", () => {
    const scan = { oil: 2, redness: 2, pores: 1, confidence: 0.9 };
    const today = { ko: "오늘", en: "today", ja: "今日", zh: "今天", ar: "اليوم" } as const;
    for (const { code: lang } of LANGS) {
      setCurrentLang(lang);
      for (const reads of [scan, { ...scan, redness: 0 }])
        for (const type of TYPES)
          for (const step of steps({ type, category: "세럼", concerns: [], avoid: [], budget: NO_LIMIT }, reads))
            if (/카메라|camera|カメラ|相机|الكاميرا/i.test(step.why)) expect(step.why, `${lang} ${step.id}`).not.toContain(today[lang]);
    }
  });

  it("stays inside the claim filter with the new steps", () => {
    for (const survey of surveys(BUDGETS.map((b) => b.won)))
      for (const step of steps(survey)) for (const text of [step.title, step.body, step.why]) expect(efficacyClean(text).ok, text).toBe(true);
  });
});

describe("the type does not contradict the answers", () => {
  const feels: FeelAnswers[] = [];
  for (const bare of [0, 1, 2, 3] as const) for (const noon of [0, 1, 2, 3] as const) for (const react of [0, 1, 2] as const) feels.push({ bare, noon, react });
  const scans = [null, ...[0, 1, 2].flatMap((oil) => [0, 1, 2].map((redness) => ({ oil, redness, pores: 0, confidence: 0.9 })))];

  it("keeps someone who said they turn shiny on the shiny side, and someone who feels no tightness off the tight side", () => {
    for (const feel of feels)
      for (const scan of scans)
        for (const concerns of [[], ["건조"], ["유분"], ["건조", "수분부족", "민감"]] as Concern[][]) {
          const { key } = textureType({ type: "중성", concerns, feel }, scan);
          const axes = axesOf(key);
          const at = JSON.stringify({ feel, scan, concerns, key });
          if (feel.bare === 3 || feel.noon >= 2) expect(axes.shine, at).toBe(true);
          if (feel.bare >= 2 && feel.noon !== 3) expect(axes.thirst, at).toBe(false);
        }
  });

  it("describes Water Gel by the tightness both ways of reaching it share", () => {
    // Reached by "comfortable" after washing with "shiny, but tight underneath" at 3 p.m.
    expect(textureType({ type: "복합성", concerns: [], feel: { bare: 2, noon: 3, react: 0 } }).key).toBe("watergel");
    expect(TEXTURE_COPY.watergel.body).not.toContain("세안하고 나면");
  });
});
