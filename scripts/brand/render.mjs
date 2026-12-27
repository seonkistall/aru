#!/usr/bin/env node
/**
 * Draws ARU's link previews and app icons from the same sources the app uses: the wordmark
 * in app/components/brand.tsx, the --tex-* colours, public/textures and the type copy in
 * lib/. Run it after any of those change, and look at what it wrote.
 *
 *   npm i --prefix /tmp/aru-fonts @fontsource-variable/noto-sans-jp \
 *     @fontsource-variable/noto-sans-sc @fontsource-variable/noto-sans-arabic
 *   node scripts/brand/render.mjs /tmp/aru-fonts [icons|og|types]
 *
 * `icons` on its own needs no fonts. The Noto faces (OFL) are only for drawing these
 * pictures. They stay outside the repo and out of package.json; the app itself uses the
 * reader's own system font for those scripts.
 *
 * Writes public/og.png, public/og/{lang}-{key}.jpg, public/icon*.png, public/icon.svg,
 * app/icon.svg, app/apple-icon.png and app/favicon.ico. Needs Node 22.18 or later, which
 * reads the .ts sources directly, and Chromium (ARU_CHROMIUM, else the preinstalled one).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { AR } from "../../lib/i18n/ar.ts";
import { EN } from "../../lib/i18n/en.ts";
import { JA } from "../../lib/i18n/ja.ts";
import { ZH } from "../../lib/i18n/zh.ts";
import { TEXTURE_COPY } from "../../lib/texture-copy.ts";
import { fontFaces } from "./font-face.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const PARTS = ["icons", "og", "types"];
const args = process.argv.slice(2);
const only = args.find((arg) => PARTS.includes(arg));
const fontDir = args.find((arg) => !PARTS.includes(arg));
const wants = (part) => !only || only === part;

const css = read("app/globals.css");
const colour = (name) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(css)[1];
const INK = colour("ink");
const WORDMARK = /viewBox="0 0 80 32"[\s\S]*?aria-hidden>([\s\S]*?)<\/svg>/.exec(read("app/components/brand.tsx"))[1];
const wordmark = (height) =>
  `<svg viewBox="0 0 80 32" height="${height}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${WORDMARK}</svg>`;
const texture = (key) => `data:image/webp;base64,${readFileSync(resolve(root, `public/textures/${key}.webp`)).toString("base64")}`;

// ── Link previews ───────────────────────────────────────────────────────────
const PRETENDARD = "node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
const noto = (name) => resolve(fontDir ?? "", `node_modules/@fontsource-variable/${name}/wght.css`);
const LANGS = {
  ko: { dict: null, font: resolve(root, PRETENDARD), tracking: -0.025, leading: 1.02, gap: 22 },
  en: { dict: EN, font: resolve(root, PRETENDARD), tracking: -0.045, leading: 0.98, gap: 24 },
  ja: { dict: JA, font: noto("noto-sans-jp"), tracking: -0.02, leading: 1.14, gap: 26, breakAt: /(?=(?:ジェル|バーム)$)/ },
  zh: { dict: ZH, font: noto("noto-sans-sc"), tracking: -0.02, leading: 1.14, gap: 26 },
  ar: { dict: AR, font: noto("noto-sans-arabic"), tracking: 0, leading: 1.34, gap: 30, rtl: true },
};

// The texture: width, and its centre from the inline-start and top edges of 1200 x 630.
const ART = {
  watergel: [980, 880, 330],
  jelly: [960, 960, 340],
  dew: [1000, 860, 330],
  foam: [900, 980, 330],
  cream: [900, 980, 310],
  balm: [1000, 930, 340],
  milk: [920, 960, 330],
  cotton: [900, 980, 310],
};

function card({ lang, key, title, line }) {
  const { font, tracking, leading, gap, rtl } = LANGS[lang];
  const [size, x, y] = ART[key];
  const side = rtl ? "right" : "left";
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}"><style>
    ${fontFaces(font, "Card", title.join("") + line)}
    * { margin: 0; box-sizing: border-box; }
    /* Cropped here and not on body, whose overflow would become the page's scroll area. */
    main { position: relative; width: 1200px; height: 630px; overflow: hidden; background: ${colour(`tex-${key}`)}; color: ${INK}; font-family: Card; }
    .art { position: absolute; width: ${size}px; ${side}: ${x - size / 2}px; top: ${y - size / 2}px; ${rtl ? "transform: scaleX(-1);" : ""} }
    .mark { position: absolute; ${side}: 64px; top: 56px; }
    .copy { position: absolute; ${side}: 64px; bottom: 54px; }
    h1 { width: max-content; font-size: 100px; font-weight: 800; line-height: ${leading}; letter-spacing: ${tracking}em; margin-${side}: ${Math.min(0, tracking)}em; white-space: nowrap; }
    h1 span { display: block; }
    p { margin-top: ${gap}px; max-width: 620px; font-size: 38px; font-weight: 500; line-height: 1.34; text-wrap: balance; word-break: ${lang === "ko" ? "keep-all" : "normal"}; }
  </style><main><img class="art" src="${texture(key)}"><div class="mark">${wordmark(52)}</div>
  <div class="copy"><h1>${title.map((part) => `<span>${part}</span>`).join("")}</h1>${line ? `<p>${line}</p>` : ""}</div></main></html>`;
}

async function shoot(page, html, box) {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(async ({ width, heights }) => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode()));
    if (![...document.fonts].some((face) => face.status === "loaded")) throw new Error("no font loaded");
    const h1 = document.querySelector("h1");
    const height = heights[Math.min(h1.children.length, heights.length) - 1];
    h1.style.fontSize = `${100 * Math.min(width / h1.offsetWidth, height / h1.offsetHeight)}px`;
  }, box);
  return page.screenshot({ type: "png" });
}

// ── Icons ───────────────────────────────────────────────────────────────────
// One idea: the "a" the wordmark starts with, in ink on a texture colour. Its first two
// strokes are the letter; `scale` is how far the 26-unit letter is blown up on 512.
// Orange rather than the home screen's yellow: black on yellow is KakaoTalk's icon, and the
// two would sit side by side on a Korean phone.
const ICON_COLOUR = "tex-balm";
const LETTER = WORDMARK.trim().split("\n").slice(0, 2).join("").replace(/\s{2,}/g, "");
const icon = ({ scale, radius }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="${colour(ICON_COLOUR)}"/>` +
  `<g transform="translate(256 256) scale(${scale}) translate(-14 -16.5)" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${LETTER}</g></svg>\n`;
const png = (svg, size) => sharp(Buffer.from(svg), { density: 288 }).resize(size, size).png({ compressionLevel: 9 });

/** An .ico holding PNGs, which every browser since IE 11 reads. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(({ data }) => data)]);
}

const save = (path, data) => {
  writeFileSync(resolve(root, path), data);
  console.log(`${path}  ${(data.length / 1024).toFixed(1)} KB`);
};

if (wants("icons")) {
  const any = icon({ scale: 12.4, radius: 112 });
  // Launchers cut a maskable icon down to a circle 80% wide; the letter stays inside it.
  const full = icon({ scale: 11.2, radius: 0 });
  save("public/icon.svg", any);
  save("app/icon.svg", any);
  save("public/icon-192.png", await png(any, 192).toBuffer());
  save("public/icon-512.png", await png(any, 512).toBuffer());
  save("public/icon-maskable-512.png", await png(full, 512).removeAlpha().toBuffer());
  save("app/apple-icon.png", await png(icon({ scale: 11.6, radius: 0 }), 180).removeAlpha().toBuffer());
  // Fuller at tab size, where the margin costs more than it gives.
  const tab = icon({ scale: 14.6, radius: 96 });
  save("app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(tab, size).toBuffer() })))));
}

if (wants("og") || wants("types")) {
  const missing = Object.entries(LANGS).filter(([, { font }]) => !existsSync(font));
  if (missing.length) throw new Error(`No font for ${missing.map(([lang]) => lang).join(", ")}. See the npm line at the top of this file.`);
  const browser = await chromium.launch({ executablePath: process.env.ARU_CHROMIUM ?? "/opt/pw-browsers/chromium" });
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  if (wants("og")) {
    const title = EN["내 피부는 어떤 제형일까?"].replace(" is ", " is\n").split("\n");
    const shot = await shoot(page, card({ lang: "en", key: "dew", title, line: "" }), { width: 760, heights: [230, 300] });
    save("public/og.png", await sharp(shot).png({ palette: true, colours: 256, dither: 1, effort: 10 }).toBuffer());
  }
  if (wants("types")) {
    mkdirSync(resolve(root, "public/og"), { recursive: true });
    for (const [lang, { dict, breakAt }] of Object.entries(LANGS)) {
      for (const [key, copy] of Object.entries(TEXTURE_COPY)) {
        const say = (text) => (dict ? dict[text] : text);
        if (!say(copy.name) || !say(copy.line)) throw new Error(`${lang} has no copy for ${key}`);
        const title = say(copy.name).split(/\s+/).flatMap((word) => (breakAt ? word.split(breakAt) : [word]));
        const shot = await shoot(page, card({ lang, key, title, line: say(copy.line) }), { width: 660, heights: [310, 312] });
        let quality = 82;
        let data;
        do data = await sharp(shot).jpeg({ quality, mozjpeg: true }).toBuffer();
        while (data.length > 88 * 1024 && (quality -= 4) > 60);
        save(`public/og/${lang}-${key}.jpg`, data);
      }
    }
  }
  await browser.close();
}
