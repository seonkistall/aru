import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * The @font-face rules of a split web font (Pretendard, @fontsource-variable/*) that `text`
 * needs, under `family`, with the files inlined, so a page built from a string can use them.
 */
export function fontFaces(cssFile, family, text) {
  const points = [...new Set(text)].map((ch) => ch.codePointAt(0));
  const rules = readFileSync(cssFile, "utf8").match(/@font-face\s*{[^}]*}/g) ?? [];
  const wanted = rules.filter((rule) => {
    const range = /unicode-range:\s*([^;}]+)/.exec(rule)?.[1];
    if (!range) return true;
    return range.split(",").some((part) => {
      const [from, to] = part.trim().replace(/^U\+/i, "").split("-").map((hex) => parseInt(hex, 16));
      return points.some((p) => p >= from && p <= (to ?? from));
    });
  });
  if (!wanted.length) throw new Error(`${cssFile} has no face for "${text.slice(0, 40)}"`);
  return wanted
    .map((rule) =>
      rule
        .replace(/font-family:[^;]+;/, `font-family: "${family}";`)
        .replace(/url\(["']?([^"')]+)["']?\)/g, (_, url) => `url(data:font/woff2;base64,${readFileSync(resolve(dirname(cssFile), url)).toString("base64")})`),
    )
    .join("\n");
}
