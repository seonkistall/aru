import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Feedback } from "@/app/scan/feedback";
import { UsualCheck } from "@/app/scan/usual-check";
import type { Comparison } from "@/lib/scan-memory";
import type { SkinReads } from "@/lib/skin";

const card = (usual: Comparison) => renderToStaticMarkup(createElement(UsualCheck, { usual }));
const axis = (verdict: "up" | "down" | "same" | "unclear") => ({ verdict, change: 0, needed: 0.3 });

describe("the comparison with someone's own photos", () => {
  it("says why when there is nothing to compare with", () => {
    expect(card({ state: "first" })).toContain("오늘 찍은 사진이 기준이에요");
    expect(card({ state: "light" })).toContain("빛이나 거리가 달라서 비교하지 않았어요");
    for (const state of ["first", "light"] as const) expect(card({ state })).not.toContain("<dl");
  });

  it("tells a change from no change and from not knowing, and gives no score", () => {
    const html = card({ state: "compared", from: new Date(2026, 8, 28).getTime(), to: new Date(2026, 10, 2).getTime(), axes: { oil: axis("up"), redness: axis("same"), texture: axis("unclear") } });
    expect(html).toMatch(/9월 28일\s*~\s*11월 2일에 비슷한 빛에서/);
    expect(html).toContain("평소보다 많이 보여요");
    expect(html).toContain("평소와 비슷해요");
    expect(html).toContain("구분하기 어려워요");
    expect(html).toContain("사진마다 생기는 차이보다");
    expect(html).not.toMatch(/\d+%/);
  });

  it("always says the model is on trial and takes every photo for the same person", () => {
    expect(card({ state: "first" })).toContain("시험 중인 ARU 자체 모델");
    expect(card({ state: "first" })).toContain("모두 한 사람으로 보고");
  });
});

const READS = {
  oil: { value: "유분 많음", level: 2, calm: false },
  pores: { value: "결 보통", level: 1, calm: true },
  redness: { value: "붉은기 낮음", level: 0, calm: true },
  retakeRecommended: false,
  raw: {},
} as unknown as SkinReads;
const question = (blind: boolean) => renderToStaticMarkup(createElement(Feedback, { reads: READS, cropDataUrl: null, captureMeta: null, blind }));

describe("the label asked before the reading", () => {
  it("offers all three answers on each axis with none chosen, and cannot be saved empty", () => {
    const html = question(true);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(9);
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>저장하고 결과 보기/);
    expect(html).not.toContain("이 결과가 실제 피부와 비슷한가요?");
  });

  it("leaves everyone else's question as it was", () => {
    expect(question(false)).toContain("이 결과가 실제 피부와 비슷한가요?");
    expect(question(false)).not.toContain("aria-pressed");
  });
});
