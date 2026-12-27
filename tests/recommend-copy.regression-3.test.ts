import { afterEach, describe, expect, it } from "vitest";
import { recommend, type Survey } from "@/lib/recommend";
// Dictionaries load per locale in the browser (lib/i18n/core.ts); this test
// switches language synchronously, so it registers all four up front.
import "@/lib/i18n/all";
import { setCurrentLang, type Lang } from "@/lib/i18n/core";

const creamSurvey: Survey = {
  type: "복합성",
  concerns: ["붉은기"],
  budget: 39000,
  avoid: [],
  category: "크림",
};

afterEach(() => setCurrentLang("ko"));

describe("recommendation sentence grammar", () => {
  // Regression: ISSUE-003 — variable categories produced "크림예요" and "세럼로".
  // Found by product QA on 2026-07-19.
  // Report: .gstack/qa-reports/qa-report-aru-local-2026-07-19.md
  // The 2026-12 redesign took the category out of the sentence: it is the heading above it.
  it("keeps variable Korean words away from the particles that change with them", () => {
    setCurrentLang("ko");
    for (const survey of [creamSurvey, { ...creamSurvey, category: "세럼" as const, budget: 15000 }]) {
      const reason = recommend(survey, null).picks[0]?.reason ?? "";
      expect(reason).toContain("고민에 맞춰 골랐어요.");
      expect(reason).toContain("성분이 담겨 있어요.");
      expect(reason).not.toMatch(/(크림|세럼)(예요|이에요|로|으로)/);
    }
  });

  it.each(["en", "ja", "zh", "ar"] as const)("translates the neutral category template in %s", (lang: Lang) => {
    setCurrentLang(lang);
    const reason = recommend(creamSurvey, null).picks[0]?.reason ?? "";

    expect(reason).not.toMatch(/[가-힣]/);
    if (lang === "en") expect(reason).toMatch(/^Matched to what you told us: redness\. Contains \S/);
  });
});
