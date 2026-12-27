#!/usr/bin/env node
/**
 * Draws the pictures for the two weeks of posts in docs/launch-kit-2026-12.md: 13 posters,
 * 1080 x 1350, in Korean and in Japanese. Same sources as render.mjs, which also says how to
 * install the Noto faces.
 *
 *   node scripts/brand/launch-kit.mjs /tmp/aru-fonts <output directory>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { TEXTURE_COPY } from "../../lib/texture-copy.ts";
import { fontFaces } from "./font-face.mjs";
import { colour, INK, languages, requireFonts, texture, wordmark } from "./shared.mjs";

const [fontDir, out] = process.argv.slice(2);
if (!fontDir || !out) throw new Error("usage: node scripts/brand/launch-kit.mjs <font directory> <output directory>");
const { ko, ja } = languages(fontDir);
const LANGS = { ko, ja };
requireFonts(LANGS);

const HOST = "aru-beauty.vercel.app";
const KEYS = Object.keys(TEXTURE_COPY);

// Words that only exist on the posters. Everything else is read from the app's dictionaries.
const WORDS = {
  ko: { title: "내 피부는\n어떤 제형일까?", pick: "나는 어느 쪽?", pair: "같이 써도 되는 제품,\n몇 개나 될까?", log: "일주일에 한 번,\n세 번 누르기", week: "예시 화면. 한 칸이 한 주" },
  ja: { title: "私の肌は、\nどんなテクスチャー？", pick: "あなたはどれ？", pair: "一緒に使えるアイテム、\nいくつある？", log: "週に一度、\n3回タップ", week: "表示例：1マスが1週間" },
};
const QUESTIONS = {
  "question-bare": { art: "cream", ask: "세안하고 30분, 아무것도 안 바르면?", options: ["얼굴 전체가 당겨요", "볼만 당겨요", "편안해요", "벌써 번들거려요"] },
  "question-noon": { art: "dew", ask: "오후 3시, 거울 속 T존은?", options: ["보송해요", "은은하게 윤이 나요", "번들거려요", "번들거리는데 속은 당겨요"] },
};
// sharedShelf("dew", "milk") in lib/share-type.ts: they differ on shine only.
const PAIR = { types: ["dew", "milk"], shared: ["클렌저", "토너", "세럼", "마스크팩"], own: ["크림", "선크림"] };
// No trend on purpose: a row that ends calmer than it began reads as a before and after.
const WEEKS = ["dew", "foam", "dew", "watergel", "dew", "dew"];

function page(lang, background, body, extra = "") {
  const { font, tracking, leading } = LANGS[lang];
  const wrap = lang === "ko" ? "keep-all" : "auto-phrase";
  const text = body.replace(/<[^>]*>/g, "") + HOST;
  return `<!doctype html><style>
    ${fontFaces(font, "Card", text)}
    * { margin: 0; box-sizing: border-box; }
    main { position: relative; width: 1080px; height: 1350px; overflow: hidden; background: ${background}; color: ${INK}; font-family: Card; word-break: ${wrap}; }
    .mark { position: absolute; left: 72px; top: 72px; }
    .host { position: absolute; left: 72px; right: 72px; bottom: 64px; font-size: 32px; font-weight: 600; }
    h1 { font-size: 104px; font-weight: 800; line-height: ${Math.max(leading, 1.1)}; letter-spacing: ${tracking}em; white-space: pre; }
    p { font-size: 42px; font-weight: 500; line-height: 1.4; }
    .head { position: absolute; left: 72px; right: 72px; top: 178px; }
    ${extra}
  </style><main lang="${lang}"><div class="mark">${wordmark(60)}</div>${body}<div class="host">${HOST}/t/${lang}</div></main>`;
}

const img = (key, style) => `<img src="${texture(key)}" style="position:absolute;${style}">`;
const block = (key, inner, style = "") => `<div style="position:relative;overflow:hidden;background:${colour(`tex-${key}`)};${style}">${inner}</div>`;

function posters(lang) {
  const { dict } = LANGS[lang];
  const say = (text) => {
    const found = dict ? dict[text] : text;
    if (!found) throw new Error(`${lang} has no words for "${text}"`);
    return found;
  };
  const words = WORDS[lang];
  const cards = {};

  cards.question = page(lang, "#fff", `<div class="head"><h1>${words.title}</h1></div>
    <div style="position:absolute;left:0;right:0;top:470px;height:730px;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr">
    ${KEYS.map((key) => block(key, `<b style="position:absolute;left:22px;top:20px;font-size:${lang === "ja" ? 27 : 32}px">${say(TEXTURE_COPY[key].name)}</b>${img(key, "width:270px;left:50%;top:58%;transform:translate(-50%,-50%)")}`)).join("")}</div>`);

  for (const key of KEYS) {
    cards[key] = page(lang, colour(`tex-${key}`), `${img(key, `width:1000px;left:40px;top:${key === "dew" ? 372 : 330}px`)}
      <div class="head"><h1 style="font-size:132px">${say(TEXTURE_COPY[key].name)}</h1><p style="margin-top:22px">${say(TEXTURE_COPY[key].line)}</p></div>`);
  }

  for (const [name, { art, ask, options }] of Object.entries(QUESTIONS)) {
    cards[name] = page(lang, colour(`tex-${art}`), `<div class="head"><h1 style="font-size:92px">${say(ask).replace(/([,、])\s*/, "$1\n")}</h1></div>
      <div style="position:absolute;left:72px;right:72px;bottom:170px;display:grid;gap:22px">${options.map((option) => `<div style="background:#fff;border-radius:20px;padding:36px 40px;font-size:42px;font-weight:600">${say(option)}</div>`).join("")}</div>`);
  }

  const [a, b] = PAIR.types;
  const list = (items, tone) => items.map((item) => `<span style="display:inline-block;margin:0 14px 14px 0;padding:18px 30px;border-radius:999px;font-size:36px;font-weight:600;${tone}">${say(item)}</span>`).join("");
  cards.pair = page(lang, "#fff", `<div class="head"><h1 style="font-size:88px">${words.pair}</h1></div>
    <div style="position:absolute;left:0;right:0;top:420px;height:400px;display:grid;grid-template-columns:1fr 1fr">${[a, b].map((key) => block(key, `<b style="position:absolute;z-index:1;left:36px;top:26px;font-size:44px">${say(TEXTURE_COPY[key].name)}</b>${img(key, "width:370px;left:54%;top:58%;transform:translate(-50%,-50%)")}`)).join("")}</div>
    <div style="position:absolute;left:72px;right:72px;top:856px"><p style="font-weight:700;margin-bottom:18px">${say("6개 중 {n}개는 같이 써도 돼요").replace("{n}", PAIR.shared.length)}</p>${list(PAIR.shared, `background:${INK};color:#fff`)}
    <p style="font-weight:700;font-size:34px;margin:10px 0 14px">${say("각자 따로")}</p>${list(PAIR.own, `border:2px solid ${INK}`)}</div>`);

  cards.log = page(lang, colour("tex-watergel"), `<div class="head"><h1>${words.log}</h1></div>
    <div style="position:absolute;left:72px;right:72px;top:520px;display:grid;gap:18px">${["이번 주 번들거림은?", "당기는 느낌은?", "따갑거나 붉어진 날은?"].map((ask) => `<div style="background:#fff;border-radius:20px;padding:30px 40px;font-size:40px;font-weight:600">${say(ask)}</div>`).join("")}</div>
    <div style="position:absolute;left:72px;right:72px;top:930px"><div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px">${WEEKS.map((key) => block(key, img(key, "width:190px;left:50%;top:50%;transform:translate(-50%,-50%)"), "height:200px;border:2px solid #fff")).join("")}</div><p style="font-size:28px;margin-top:16px">${words.week}</p></div>`);
  return cards;
}

const browser = await chromium.launch({ executablePath: process.env.ARU_CHROMIUM ?? "/opt/pw-browsers/chromium" });
const tab = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
for (const lang of Object.keys(LANGS)) {
  mkdirSync(resolve(out, lang), { recursive: true });
  for (const [name, html] of Object.entries(posters(lang))) {
    await tab.setContent(html, { waitUntil: "load" });
    const problem = await tab.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode()));
      if (![...document.fonts].some((face) => face.status === "loaded")) return "no font loaded";
      const h1 = document.querySelector("h1");
      let size = parseFloat(getComputedStyle(h1).fontSize);
      while (h1.scrollWidth > h1.clientWidth && size > 60) h1.style.fontSize = `${(size -= 2)}px`;
      return h1.scrollWidth > h1.clientWidth ? "the headline does not fit" : null;
    });
    if (problem) throw new Error(`${lang}/${name}: ${problem}`);
    const data = await sharp(await tab.screenshot({ type: "png" })).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    writeFileSync(resolve(out, lang, `${name}.jpg`), data);
    console.log(`${lang}/${name}.jpg  ${(data.length / 1024).toFixed(1)} KB`);
  }
}
await browser.close();
