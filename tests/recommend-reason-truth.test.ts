import { afterEach, describe, expect, it } from "vitest";
import { efficacyClean, recommend, type Survey } from "@/lib/recommend";
import "@/lib/i18n/all";
import { setCurrentLang } from "@/lib/i18n/core";
import { CATEGORIES } from "@/lib/survey-start";
import { SKUS, type Concern, type SkinType } from "@/lib/skus";

/**
 * The reason on a card is a statement about that product, so each sentence is checked
 * against the catalogue row it stands on.
 *
 * Before the 2026-12 redesign's review, a product that matched no concern read "picked for
 * {type} skin" whether or not the catalogue listed it for that type: a retinoid eye serum
 * listed for dry, normal and combination skin said it was picked for sensitive skin. Every
 * type was also shown the same products, because a category holds two to four of them.
 */
const TYPES: SkinType[] = ["지성", "건성", "복합성", "민감성", "중성"];
const CONCERN_SETS: Concern[][] = [[], ["모공"], ["붉은기", "건조"], ["잡티", "탄력", "각질"]];
const SCANS = [null, { oil: 2, redness: 2, pores: 1, confidence: 0.9, retakeRecommended: false }] as Parameters<typeof recommend>[1][];

const every = (visit: (survey: Survey, scan: (typeof SCANS)[number], result: ReturnType<typeof recommend>) => void) => {
  for (const type of TYPES)
    for (const category of CATEGORIES)
      for (const concerns of CONCERN_SETS)
        for (const budget of [19000, 999999])
          for (const scan of SCANS) {
            const survey: Survey = { type, category, concerns, budget, avoid: [] };
            visit(survey, scan, recommend(survey, scan));
          }
};

afterEach(() => setCurrentLang("ko"));

describe("each sentence of a reason is true of its product", () => {
  it("names the skin type only for a product listed for it", () => {
    let named = 0;
    every((survey, _scan, { picks }) => {
      for (const { sku, reason } of picks) {
        if (!reason.includes(`${survey.type} 피부에 맞춰 골랐어요`)) continue;
        named += 1;
        expect(sku.forTypes, `${sku.id} for ${survey.type}`).toContain(survey.type);
      }
    });
    expect(named).toBeGreaterThan(0);
  });

  it("names the camera only for a concern the visitor did not type and the camera saw", () => {
    let named = 0;
    every((survey, scan, { picks }) => {
      for (const { sku, reason } of picks) {
        const seen = /카메라에서 본 ([^.]*?)(?:에 맞춰|도 함께)/.exec(reason)?.[1];
        if (!seen) continue;
        named += 1;
        expect(scan).not.toBeNull();
        for (const concern of seen.split(", ") as Concern[]) {
          expect(sku.concerns).toContain(concern);
          expect(survey.concerns).not.toContain(concern);
        }
      }
    });
    expect(named).toBeGreaterThan(0);
  });

  it("keeps a product that matches nothing only when nothing else is left, and says so", () => {
    every((survey, _scan, { picks }) => {
      const unmatched = picks.filter(({ reason }) => reason.includes("내 피부 타입에 맞춘 제품은 아니에요"));
      if (unmatched.length) expect(unmatched.length, `${survey.type} ${survey.category}`).toBe(picks.length);
    });
  });

  it("passes the efficacy filter and never falls back to the bare sentence", () => {
    every((_survey, _scan, { picks }) => {
      for (const { sku, reason } of picks) {
        expect(efficacyClean(reason).ok, reason).toBe(true);
        expect(reason, `${sku.id} lost its ingredients to the filter`).toContain("성분이 담겨 있어요.");
      }
    });
  });

  it("does not say the same thing about every product on the screen", () => {
    const { picks } = recommend({ type: "건성", category: "크림", concerns: [], budget: 999999, avoid: [] }, null);
    expect(picks.length).toBeGreaterThan(1);
    expect(new Set(picks.map((pick) => pick.reason)).size).toBe(picks.length);
  });
});

describe("two types are not shown the same shelf", () => {
  it("leaves out what the catalogue lists for neither the type nor a concern", () => {
    for (const category of CATEGORIES) {
      const shelves = TYPES.map((type) => recommend({ type, category, concerns: [], budget: 999999, avoid: [] }, null).picks.map((pick) => pick.sku.id).sort().join());
      expect(new Set(shelves).size, category).toBeGreaterThan(1);
    }
  });

  /**
   * The catalogue's own gaps. In these a visitor who named no concern is shown the whole
   * category with the sentence that says it is not for their type. A gap that closes, or a
   * new one, changes this list on purpose.
   */
  it("has these gaps, and no others, where the catalogue lists nothing for a type", () => {
    const gaps = TYPES.flatMap((type) => CATEGORIES.filter((category) => !SKUS.some((sku) => sku.category === category && sku.forTypes.includes(type))).map((category) => `${type} ${category}`));
    expect(gaps).toEqual(["지성 에센스", "민감성 아이크림", "중성 마스크팩"]);
  });
});

describe("the sentences in other languages", () => {
  it("reads as English mid-sentence, without the capitals of a label", () => {
    setCurrentLang("en");
    const plain = recommend({ type: "복합성", category: "아이크림", concerns: [], budget: 999999, avoid: [] }, null).picks[0].reason;
    expect(plain).toMatch(/^Picked for combination skin\. Contains .+ and .+\.$/);
  });
});
