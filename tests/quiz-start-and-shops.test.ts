import { afterEach, describe, expect, it } from "vitest";
import { firstVisitLang } from "@/lib/i18n";
import { registerDict, setCurrentLang } from "@/lib/i18n/core";
import { EN } from "@/lib/i18n/en";
import { recommend, type Survey } from "@/lib/recommend";
import { firstShopLink, orderedShopLinks, shopLinkLabel } from "@/lib/shop-link";
import { SKUS } from "@/lib/skus";
import { BUDGETS, CATEGORIES, START_BUDGET, startCategory } from "@/lib/survey-start";
import { TEXTURE_KEYS } from "@/lib/texture-type";

afterEach(() => setCurrentLang("ko"));

describe("what the quiz fills in for the visitor", () => {
  const types: Survey["type"][] = ["건성", "지성", "복합성", "중성", "민감성"];

  it("starts every type on a kind of product that has something to show", () => {
    for (const key of TEXTURE_KEYS) {
      expect(CATEGORIES).toContain(startCategory(key));
      for (const type of types) {
        const { picks, relaxed } = recommend({ type, concerns: [], budget: START_BUDGET, avoid: [], category: startCategory(key) }, null);
        expect(picks.length, `${key} ${type}`).toBeGreaterThan(0);
        expect(relaxed, `${key} ${type}`).toBeNull();
      }
    }
  });

  it("offers every kind of product the catalogue has", () => {
    expect([...new Set(SKUS.map((sku) => sku.category))].filter((category) => !CATEGORIES.includes(category))).toEqual([]);
  });

  it("has a no-limit chip above every price in the catalogue", () => {
    expect(START_BUDGET).toBe(BUDGETS[BUDGETS.length - 1].won);
    expect(Math.max(...SKUS.map((sku) => sku.price))).toBeLessThan(START_BUDGET);
  });

  it("never quotes a budget to someone who set none", () => {
    const result = recommend({ type: "건성", concerns: ["건조"], budget: START_BUDGET, avoid: [], category: "세럼" }, null);
    const said = [...result.picks.map((pick) => pick.reason), ...[...result.routine.am, ...result.routine.pm].map((step) => step.why ?? "")];
    for (const text of said) expect(text).not.toMatch(/예산|999/);
  });
});

describe("the shop a visitor is shown first", () => {
  const sku = SKUS[0];

  it("is a Korean shop for a Korean reader and the web search for everyone else", () => {
    setCurrentLang("ko");
    expect(firstShopLink(sku).kind).not.toBe("global");
    registerDict("en", EN);
    setCurrentLang("en");
    for (const each of SKUS) expect(firstShopLink(each).kind, each.id).toBe("global");
  });

  it("only changes the order: the same links, none dropped", () => {
    for (const lang of ["ko", "en"] as const) {
      registerDict("en", EN);
      setCurrentLang(lang);
      expect([...orderedShopLinks(sku)].map((link) => link.label).sort()).toEqual([...sku.commerceLinks].map((link) => link.label).sort());
    }
  });

  it("says a search is a search, not a product page", () => {
    setCurrentLang("ko");
    const global = sku.commerceLinks.find((link) => link.kind === "global")!;
    expect(shopLinkLabel(global)).toBe("파는 곳 찾아보기");
    expect(shopLinkLabel(firstShopLink(sku))).toMatch(/에서 제품 보기$/);
  });
});

describe("the language of a first visit", () => {
  it("follows the address, then the browser's own order, then English", () => {
    expect(firstVisitLang("/t/ja/dew", ["ko-KR"])).toBe("ja");
    expect(firstVisitLang("/", ["fr-FR", "zh-TW", "ko"])).toBe("zh");
    expect(firstVisitLang("/", ["ko-KR", "en-US"])).toBe("ko");
    // Back from a shop to /report, on an English phone, after arriving on a Korean page.
    expect(firstVisitLang("/report", ["en-US"], "ko")).toBe("ko");
    expect(firstVisitLang("/t/ja/dew", ["en-US"], "ko")).toBe("ja");
    expect(firstVisitLang("/report", ["ja"], "xx")).toBe("ja");
    expect(firstVisitLang("/", ["fr-FR", "de"])).toBe("en");
    expect(firstVisitLang("/", [])).toBe("en");
  });

  it("reads a language only out of a type page's address", () => {
    expect(firstVisitLang("/t/xx/dew", ["ja"])).toBe("ja");
    expect(firstVisitLang("/ja", ["ko"])).toBe("ko");
    expect(firstVisitLang("/t/jaguar", ["ko"])).toBe("ko");
  });
});
