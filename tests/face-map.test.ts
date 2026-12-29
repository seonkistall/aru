import { describe, expect, it } from "vitest";
import { SPOT, SPOTS, todaysPoint, type Spot } from "@/lib/face-map";
import { efficacyClean, NO_BUDGET_LIMIT, pickForConcern, recommend, type ScanReads, type Survey } from "@/lib/recommend";
import { ingredientNames, rolesFor } from "@/lib/ingredients";
import { headlineFor, overallFor, type SkinLevel } from "@/lib/skin";
import { SKUS, type Avoid, type SkinType } from "@/lib/skus";

const scan = (oil: number, redness: number, pores: number, more: Partial<NonNullable<ScanReads>> = {}): NonNullable<ScanReads> => ({ oil, redness, pores, confidence: 0.8, ...more });
const survey: Survey = { type: "건성", concerns: [], budget: NO_BUDGET_LIMIT, avoid: [], category: "크림" };
const pickFor = (spot: Spot, answers: Survey | null) => pickForConcern(SPOT[spot].concern, answers, SPOT[spot].role);

describe("today's point", () => {
  it.each([
    ["nothing stood out", scan(1, 0, 0), null],
    ["the strongest reading leads", scan(0, 1, 2), "pores"],
    ["oil that is only slight never leads, because the picks do not use it", scan(1, 1, 0), "redness"],
    ["redness leads between equals", scan(2, 2, 2), "redness"],
    ["a photo to take again points nowhere", scan(2, 2, 2, { retakeRecommended: true }), null],
    ["nor does one that is too uncertain", scan(2, 2, 2, { confidence: 0.4 }), null],
    ["nor no photo at all", null, null],
  ])("%s", (_, reads, point) => {
    expect(todaysPoint(reads)).toBe(point);
  });

  // "피부 컨디션이 비교적 안정적이에요" stood above "양볼 · 붉은기 약간" and a product for it.
  it("is what the headline above it speaks of, and without one the headline says so", () => {
    const names: Record<string, RegExp> = { oil: /유분/, redness: /붉은기|순한 루틴/, pores: /피부결/, null: /도드라지는 곳이 없어요/ };
    const bucket = (level: SkinLevel) => ({ value: "", level, calm: level === 0, confidence: 0.8 });
    for (const oil of [0, 1, 2] as const) for (const redness of [0, 1, 2] as const) for (const pores of [0, 1, 2] as const) {
      const headline = headlineFor(bucket(oil), bucket(redness), bucket(pores));
      expect(headline, `${oil}${redness}${pores}`).toMatch(names[String(todaysPoint(scan(oil, redness, pores)))]);
      // "대체로 안정" stood in the row under "붉은기 뚜렷".
      const calm = overallFor(bucket(oil), bucket(redness), bucket(pores), 0.8).calm;
      expect(calm && Math.max(oil, redness, pores) === 2, `overall ${oil}${redness}${pores}`).toBe(false);
    }
  });

  it("is always something the picks went by", () => {
    for (const oil of [0, 1, 2]) for (const redness of [0, 1, 2]) for (const pores of [0, 1, 2]) {
      const reads = scan(oil, redness, pores);
      const point = todaysPoint(reads);
      if (!point) continue;
      const concerns = (["클렌저", "토너", "세럼", "크림"] as const).flatMap((category) => recommend({ ...survey, category }, reads).picks.flatMap((pick) => pick.fromCamera));
      expect(concerns, `${oil}${redness}${pores}`).toContain(SPOT[point].concern);
    }
  });
});

describe("the product under the photo", () => {
  it("is for that concern, says the camera saw it, and assumes no skin type before the questions", () => {
    const picked = SPOTS.map((spot) => {
      const { concern } = SPOT[spot];
      const pick = pickFor(spot, null)!;
      expect(pick.sku.concerns).toContain(concern);
      expect(pick.fromCamera).toEqual([concern]);
      expect(pick.reason).toContain(`카메라에서 본 ${concern}`);
      expect(pick.reason).not.toMatch(/(지성|건성|복합성|민감성|중성) 피부/);
      expect(efficacyClean(pick.reason).ok).toBe(true);
      return pick.sku.id;
    });
    expect(new Set(picked).size, "three places, three products").toBe(3);
  });

  // The box says "we look at sebum-balance ingredients first" right above the product. It
  // offered a toner with none.
  it("has the ingredient the box names, and its reason names it, before the questions", () => {
    for (const spot of SPOTS) {
      const { sku, reason } = pickFor(spot, null)!;
      const having = sku.ingredientKeys.filter((key) => rolesFor([key]).includes(SPOT[spot].role));
      expect(having, spot).not.toEqual([]);
      expect(ingredientNames(having).some((name) => reason.includes(name)), `${spot}: ${reason}`).toBe(true);
    }
  });

  it("goes by that ingredient once the skin type suits as well", () => {
    for (const spot of SPOTS) for (const type of ["지성", "복합성", "민감성", "건성", "중성"] as SkinType[]) {
      const { sku } = pickFor(spot, { ...survey, type })!;
      const has = (keys: string[]) => rolesFor(keys).includes(SPOT[spot].role);
      const better = SKUS.filter((other) => ["토너", "에센스", "세럼", "크림"].includes(other.category) && other.forTypes.includes(type) && other.concerns.includes(SPOT[spot].concern) && has(other.ingredientKeys));
      expect(sku.forTypes, `${spot}, ${type}`).toContain(type);
      expect(has(sku.ingredientKeys), `${spot}, ${type}: ${sku.id}`).toBe(better.length > 0);
    }
  });

  it("does not say it was chosen for a concern from the answers, which it was not", () => {
    const { reason } = pickFor("redness", { ...survey, concerns: ["건조"] })!;
    expect(reason).toContain("카메라에서 본 붉은기에 맞춰");
    expect(reason).not.toContain("건조");
  });

  it("never offers an ingredient the visitor avoids, and offers nothing rather than stretch a limit", () => {
    const all: Avoid[] = ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"];
    for (const spot of SPOTS) {
      for (const avoid of all) {
        const pick = pickFor(spot, { ...survey, avoid: [avoid] });
        if (pick) expect(pick.sku.freeOf, `${spot}, ${avoid}`).toContain(avoid);
      }
      expect(pickFor(spot, { ...survey, budget: 1 })).toBeNull();
    }
    // Some of those do find a product, so the loop above is not empty.
    expect(all.some((avoid) => pickFor("redness", { ...survey, avoid: [avoid] }))).toBe(true);
  });
});

describe("the dabs on a product", () => {
  it("stand only for what the photo showed, and for nothing when the photo was not used", () => {
    const asked: Survey = { ...survey, concerns: ["건조"] };
    for (const pick of recommend(asked, scan(0, 1, 0)).picks) expect(pick.fromCamera.every((concern) => concern === "붉은기")).toBe(true);
    for (const reads of [null, scan(2, 2, 2, { retakeRecommended: true })]) for (const pick of recommend(asked, reads).picks) expect(pick.fromCamera).toEqual([]);
  });
});
