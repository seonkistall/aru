import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { SkinReads } from "@/lib/skin";

/**
 * The /scan reading re-dated itself.
 *
 * ResultCard read `new Date()` in its render body for the date and time above the
 * reading. /scan re-renders it on unrelated state changes, so a reading taken at 23:59
 * and still on screen at 00:00 showed the next day's date. The moment is now taken once,
 * when the card first renders. Found by the cycle 118 bug hunt.
 *
 * A slot-based stand-in for useState keeps state across the two renders, as React does
 * for a card that stays mounted.
 */
const runtime = vi.hoisted(() => ({ slots: [] as unknown[], index: 0 }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const slot = runtime.index++;
      if (!(slot in runtime.slots)) runtime.slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
      return [runtime.slots[slot], (value: unknown) => void (runtime.slots[slot] = value)];
    },
  };
});

const { ResultCard } = await import("@/app/scan/result-card");

const bucket = (value: string, level: number) => ({ value, level, calm: level === 0, confidence: 0.82 });
const READS = {
  oil: bucket("유분 많음", 2),
  pores: bucket("결 약간 보임", 1),
  redness: bucket("붉은기 낮음", 0),
  overall: bucket("균형 관리 필요", 2),
  headline: "T존 유분이 도드라져 보여요",
  narrative: "",
  confidence: 0.82,
  confidenceLabel: "보통",
  retakeRecommended: false,
  retakeReasons: [],
  signals: [{ label: "조명", ok: true, detail: "분석하기 좋은 밝기예요" }],
  source: "roi-calibrated",
  extras: [],
} as unknown as SkinReads;

function render(used = true) {
  runtime.index = 0;
  return renderToStaticMarkup(ResultCard({ reads: READS, used }) as ReactElement);
}

afterEach(() => {
  vi.useRealTimers();
  runtime.slots = [];
});

describe("the /scan reading's date", () => {
  it("stays the scan's date when the card re-renders after midnight", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 23, 59, 40));
    const atScan = render();
    expect(atScan).toContain("2026. 10. 15.");

    vi.setSystemTime(new Date(2026, 9, 16, 0, 0, 5));
    const afterMidnight = render();
    expect(afterMidnight).toContain("2026. 10. 15.");
    expect(afterMidnight).toBe(atScan);
  });

  it("takes the moment of a new card's first render", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 16, 9, 0, 0));
    expect(render()).toContain("2026. 10. 16.");
  });
});

describe("the /scan reading", () => {
  it("gives no figure for how sure it is, and says whether the photo is used", () => {
    // `confidence` is how far the readings sit from their own cut points. "82%" beside the
    // word 신뢰도 told people the reading was right 82 times in 100, which nobody has measured.
    const card = render();
    expect(card).not.toMatch(/\d\s*%/);
    expect(card).not.toContain("신뢰도");
    expect(card).toContain("촬영 조건이 좋아서 추천에도 함께 반영할게요.");
    // A good photo in which nothing stands out moves no pick.
    const unused = render(false);
    expect(unused).not.toContain("추천에도 함께 반영할게요");
    expect(unused).toContain("사진에서 뚜렷하게 보이는 항목이 적어서 내 답변을 중심으로 살펴볼게요.");
  });
});
