/** What every picture script reads from the app: the colours, the wordmark, the textures, the words and a font per script. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AR } from "../../lib/i18n/ar.ts";
import { EN } from "../../lib/i18n/en.ts";
import { JA } from "../../lib/i18n/ja.ts";
import { ZH } from "../../lib/i18n/zh.ts";

export const root = resolve(import.meta.dirname, "../..");
export const read = (path) => readFileSync(resolve(root, path), "utf8");

const css = read("app/globals.css");
export const colour = (name) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(css)[1];
export const INK = colour("ink");
export const WORDMARK = /viewBox="0 0 80 32"[\s\S]*?aria-hidden>([\s\S]*?)<\/svg>/.exec(read("app/components/brand.tsx"))[1];
export const wordmark = (height) =>
  `<svg viewBox="0 0 80 32" height="${height}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${WORDMARK}</svg>`;
export const texture = (key) => `data:image/webp;base64,${readFileSync(resolve(root, `public/textures/${key}.webp`)).toString("base64")}`;

const PRETENDARD = "node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";

/** `fontDir` holds the Noto faces, installed outside the repo (see the npm line in render.mjs). */
export function languages(fontDir) {
  const noto = (name) => resolve(fontDir ?? "", `node_modules/@fontsource-variable/${name}/wght.css`);
  return {
    ko: { dict: null, font: resolve(root, PRETENDARD), tracking: -0.025, leading: 1.02, gap: 22 },
    en: { dict: EN, font: resolve(root, PRETENDARD), tracking: -0.045, leading: 0.98, gap: 24 },
    ja: { dict: JA, font: noto("noto-sans-jp"), tracking: -0.02, leading: 1.14, gap: 26, breakAt: /(?=(?:ジェル|バーム)$)/ },
    zh: { dict: ZH, font: noto("noto-sans-sc"), tracking: -0.02, leading: 1.14, gap: 26 },
    ar: { dict: AR, font: noto("noto-sans-arabic"), tracking: 0, leading: 1.34, gap: 30, rtl: true },
  };
}

export function requireFonts(langs) {
  const missing = Object.entries(langs).filter(([, { font }]) => !existsSync(font));
  if (missing.length) throw new Error(`No font for ${missing.map(([lang]) => lang).join(", ")}. See the npm line at the top of render.mjs.`);
}
