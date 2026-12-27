import { describe, expect, it } from "vitest";
import { isFeelAnswers, skinTypeFrom, TEXTURE_KEYS, textureType, type FeelAnswers } from "@/lib/texture-type";
import type { Survey } from "@/lib/recommend";

const survey = (feel?: FeelAnswers, over: Partial<Survey> = {}) => ({
  type: feel ? skinTypeFrom(feel) : ("중성" as const),
  concerns: [],
  budget: 29000,
  avoid: [],
  category: "세럼" as const,
  ...over,
  feel,
});

const everyFeel: FeelAnswers[] = [0, 1, 2, 3].flatMap((bare) =>
  [0, 1, 2, 3].flatMap((noon) => [0, 1, 2].map((react) => ({ bare, noon, react }) as FeelAnswers)),
);

describe("texture type", () => {
  it("names shiny-but-tight skin the water gel: the 수부지 / インナードライ / 外油内干 case", () => {
    expect(textureType(survey({ bare: 1, noon: 3, react: 0 })).key).toBe("watergel");
    expect(textureType(survey({ bare: 1, noon: 3, react: 2 })).key).toBe("jelly");
  });

  it("never calls someone who said shiny but tight underneath not tight", () => {
    for (const feel of everyFeel.filter((answers) => answers.noon === 3)) {
      expect(textureType(survey(feel)).scores.thirst, JSON.stringify(feel)).toBeGreaterThan(50);
    }
  });

  it("reaches all eight types from the three feel questions alone", () => {
    const reached = new Set(everyFeel.map((feel) => textureType(survey(feel)).key));
    expect([...reached].sort()).toEqual([...TEXTURE_KEYS].sort());
  });

  it("gives no type more than a third of the answer combinations", () => {
    const counts = new Map<string, number>();
    for (const feel of everyFeel) {
      const { key } = textureType(survey(feel));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, n] of counts) expect(n / everyFeel.length, key).toBeLessThanOrEqual(1 / 3);
  });

  it("keeps the thirst axis free of the camera, whatever the reading", () => {
    for (const feel of everyFeel) {
      const plain = textureType(survey(feel));
      for (const oil of [0, 1, 2]) {
        const scanned = textureType(survey(feel), { oil, redness: 2, pores: 2, confidence: 0.9 });
        expect(scanned.scores.thirst).toBe(plain.scores.thirst);
        expect(scanned.fromCamera).not.toContain("thirst");
      }
    }
  });

  it("sets aside a scan the recommender would set aside", () => {
    const feel: FeelAnswers = { bare: 2, noon: 1, react: 0 };
    const plain = textureType(survey(feel));
    expect(textureType(survey(feel), { oil: 2, redness: 2, pores: 2, confidence: 0.3 })).toEqual(plain);
    expect(textureType(survey(feel), { oil: 2, redness: 2, pores: 2, confidence: 0.9, retakeRecommended: true })).toEqual(plain);
  });

  it("lets a scan move a borderline type but not overrule clear answers", () => {
    const matte: FeelAnswers = { bare: 0, noon: 0, react: 0 };
    expect(textureType(survey(matte), { oil: 2, redness: 2, pores: 0, confidence: 0.9 }).key).toBe("cream");
  });

  it("still types a survey saved before the feel questions existed", () => {
    expect(textureType(survey(undefined, { type: "복합성", concerns: ["수분부족"] })).key).toBe("watergel");
    expect(textureType(survey(undefined, { type: "건성" })).key).toBe("cream");
    expect(textureType(survey(undefined, { type: "민감성", concerns: ["건조"] })).key).toBe("balm");
    expect(textureType({ ...survey(undefined, { type: "지성" }), feel: { bare: 9, noon: "x" } }).key).toBe("dew");
  });

  // A plain tag weighed a quarter to a half of a feel answer, so without the feel answers it
  // moved nothing: oily skin that says it is short of water came out as the type that is not
  // tight, and normal skin that says it is easily irritated as the calm one.
  it("lets the concerns speak when there are no feel answers", () => {
    expect(textureType(survey(undefined, { type: "지성", concerns: ["수분부족"] })).key).toBe("watergel");
    expect(textureType(survey(undefined, { type: "중성", concerns: ["민감"] })).key).toBe("cotton");
    expect(textureType(survey(undefined, { type: "중성" })).key).not.toBe("cotton");
  });

  it("rejects a stored feel record that is out of range", () => {
    expect(isFeelAnswers({ bare: 3, noon: 3, react: 2 })).toBe(true);
    for (const bad of [null, 1, {}, { bare: 4, noon: 0, react: 0 }, { bare: 0, noon: 0, react: 3 }, { bare: 0.5, noon: 0, react: 0 }]) {
      expect(isFeelAnswers(bad)).toBe(false);
    }
  });
});
