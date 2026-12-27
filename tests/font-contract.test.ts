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
    const [, imported] = /@import "(pretendard\/[^"]+)"/.exec(css) ?? [];
    expect(imported).toBeTruthy();
    expect(existsSync(resolve(root, "node_modules", imported))).toBe(true);
    expect(css).not.toMatch(/https?:\/\//);
    for (const file of appTsxFiles()) expect(readFileSync(file, "utf8"), file).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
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
