import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const css = readFileSync(resolve(root, "app/globals.css"), "utf8");

function appTsxFiles(dir = resolve(root, "app")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) return appTsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

describe("ARU font contract", () => {
  // The production policy allows styles and fonts from this origin only, so a remote face
  // works in development and is refused on the live site.
  it("serves its one webfont from this origin", () => {
    const [, imported] = /import\("(pretendard\/[^"]+)"\)/.exec(readFileSync(resolve(root, "lib/web-font.ts"), "utf8")) ?? [];
    expect(imported).toBeTruthy();
    expect(existsSync(resolve(root, "node_modules", imported))).toBe(true);
    expect(css).not.toMatch(/https?:\/\//);
    for (const file of appTsxFiles()) expect(readFileSync(file, "utf8"), file).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  // In the page's own stylesheet its files are asked for ahead of the scripts, and on a
  // phone's connection a Korean page then took nearly twice as long to answer a tap.
  it("asks for the webfont after the page, not with it", () => {
    expect(css).not.toMatch(/pretendard\//);
    expect(readFileSync(resolve(root, "app/layout.tsx"), "utf8")).toContain("<WebFont />");
    for (const file of appTsxFiles()) expect(readFileSync(file, "utf8"), file).not.toMatch(/import ["']pretendard/);
  });

  // Pretendard draws shared Han characters the Korean way, which a Japanese or Chinese
  // reader notices at once.
  it("gives Japanese, Chinese and Arabic readers a face of their own script first", () => {
    // zh-Hans is what a shared type page puts on its <main>.
    for (const lang of ["ja", "zh-CN", "zh-Hans", "ar"]) {
      const rule = new RegExp(`\\[lang="${lang}"\\][^{}]*\\{ --font-sans: ([^;]+);`).exec(css)?.[1] ?? "";
      expect(rule, lang).not.toBe("");
      expect(rule.split(",")[0], lang).not.toContain("Pretendard");
    }
  });

  it("has no handwritten display face left", () => {
    expect(css).not.toMatch(/Nanum Pen|Segoe Print|Comic Sans/);
    for (const file of appTsxFiles()) expect(readFileSync(file, "utf8"), file).not.toMatch(/nanum-pen|var\(--font-hand/);
  });
});
