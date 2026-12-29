import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The parts of the phone layout that source can hold cheaply. The measured half (44px
 * boxes, no sideways scroll, nothing clipped, in five languages) is in tests/e2e/.
 */
const root = resolve(import.meta.dirname, "..");
const source = (path: string) => readFileSync(resolve(root, path), "utf8");
const css = source("app/globals.css");

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const body = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css)?.[1];
  expect(body, `${selector} is not in app/globals.css`).toBeTruthy();
  return body!;
}

const minHeight = (selector: string): number => {
  const value = /min-height: ([^;]+);/.exec(rule(selector))?.[1] ?? "";
  return value === "var(--tap-min)" ? 44 : Number.parseFloat(value);
};

function consumerScreens(dir = resolve(root, "app")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["ops", "pilot", "eval", "api"].includes(entry.name)) return [];
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) return consumerScreens(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("mobile journey layout contract", () => {
  it("offers the camera and the test before the page explains itself", () => {
    const home = source("app/page.tsx");
    const hero = home.indexOf("<Hero ");
    const firstSection = home.indexOf("<section style={section}>");
    expect(hero).toBeGreaterThan(-1);
    expect(firstSection).toBeGreaterThan(hero);
    const act = home.slice(home.indexOf("function Hero("));
    expect(act).toContain('href="/scan" data-primary-action="scan"');
    expect(act).toContain('href="/survey" data-testid="hero-quiz"');
  });

  it("marks one primary action per state of the landing page", () => {
    // The first visit, and the two states of the returning panel.
    expect(source("app/page.tsx").match(/data-primary-action=/g)).toHaveLength(1);
    expect(source("app/components/return-panel.tsx").match(/data-primary-action=/g)).toHaveLength(2);
  });

  it("defines the 44px minimum and builds every shared control on it", () => {
    expect(css).toContain("--tap-min: 44px");
    for (const selector of [".btn", ".btn-sm", ".link", ".choice", ".chip", ".field", ".wordmark", ".lang-button", ".lang-list button", ".tabs button"]) {
      expect(minHeight(selector), selector).toBeGreaterThanOrEqual(44);
    }
    // Single-glyph labels (zh 好, ar لا) are narrow as well as short.
    for (const selector of [".chip", ".wordmark", ".tabs button"]) expect(rule(selector), selector).toContain("min-width: var(--tap-min)");
    expect(css).toContain("--tabbar-h: 58px");
    expect(rule(".tabbar a")).toContain("height: var(--tabbar-h)");
  });

  it("leaves room under the tab bar on every screen that has one, safe area included", () => {
    expect(rule(".with-tabbar")).toContain("var(--tabbar-h) + env(safe-area-inset-bottom)");
    expect(rule(".tabbar")).toContain("env(safe-area-inset-bottom)");
    const tabbed = /const TABBED = \[([^\]]+)\]/.exec(source("app/components/app-chrome.tsx"))?.[1].match(/\/[a-z]+/g) ?? [];
    expect(tabbed.length).toBeGreaterThan(0);
    for (const path of tabbed) expect(source(`app${path}/page.tsx`), path).toContain("with-tabbar");
  });

  // A second bar over the content is how the old report hid the product it was selling.
  it("fixes nothing over the content except the tab bar and the research language picker", () => {
    const pinned = consumerScreens().filter((path) => /position: "fixed"/.test(readFileSync(path, "utf8")));
    const allowed = [resolve(root, "app/components/app-chrome.tsx"), resolve(root, "app/scan/info-sheet.tsx")];
    expect(pinned.filter((path) => !allowed.includes(path))).toEqual([]);
  });

  it("collapses alternate care merchants behind an accessible toggle", () => {
    const care = source("app/care/page.tsx");
    expect(care).toContain("links.slice(0, 1)");
    expect(care).toContain("aria-expanded={expanded}");
    expect(care).toContain("다른 판매처 보기");
  });

  it("lets the camera quality checklist wrap instead of clipping its localized labels", () => {
    const guide = source("app/scan/guide.tsx");
    // One track per check is what broke it: six cells in the 320px content box of a
    // 360px phone are 47px each, and every longer label was cut in half (20 of 30 cells
    // over five languages). docs/scan-quality-checklist-layout.md has both tables.
    expect(guide).not.toContain("repeat(${checks.length}, 1fr)");
    const list = /<ul data-quality-checklist[\s\S]*?<\/ul>/.exec(guide)?.[0] ?? "";
    expect(list, "the checklist moved; this case checks nothing").not.toBe("");
    const floor = /minmax\((\d+)px, 1fr\)/.exec(list);
    expect(Number(floor?.[1]), "too narrow for the widest label measured (80.59px)").toBeGreaterThanOrEqual(84);
    expect(list).not.toContain('whiteSpace: "nowrap"');
    expect(list).not.toContain('overflow: "hidden"');
  });
});
