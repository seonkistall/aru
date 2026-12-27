#!/usr/bin/env node
/**
 * Writes the Google Play listing images: the app icon, the feature graphic, and four phone
 * screenshots per listing language taken from the running app, so they cannot show a screen
 * the app does not have.
 *
 *   npm run build && npm run start -- -p 3131
 *   node scripts/generate-play-assets.mjs http://127.0.0.1:3131
 *
 * Korean goes to docs/play-store/assets, English to docs/play-store/assets/en. Needs
 * Chromium (ARU_CHROMIUM, else the preinstalled one). Look at the images before uploading.
 */
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { EN } from "../lib/i18n/en.ts";
import { fontFaces } from "./brand/font-face.mjs";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "docs/play-store/assets");
const base = process.argv[2] ?? "http://127.0.0.1:3131";

await mkdir(resolve(output, "en"), { recursive: true });
// The full-bleed icon: Play rounds the corners itself.
await copyFile(resolve(root, "public/icon-maskable-512.png"), resolve(output, "app-icon-512.png"));

const browser = await chromium.launch({ executablePath: process.env.ARU_CHROMIUM ?? "/opt/pw-browsers/chromium" });

// ── Feature graphic ─────────────────────────────────────────────────────────
const css = await readFile(resolve(root, "app/globals.css"), "utf8");
const colour = (name) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(css)[1];
const wordmark = /viewBox="0 0 80 32"[\s\S]*?aria-hidden>([\s\S]*?)<\/svg>/.exec(await readFile(resolve(root, "app/components/brand.tsx"), "utf8"))[1];
const texture = `data:image/webp;base64,${(await readFile(resolve(root, "public/textures/dew.webp"))).toString("base64")}`;
const title = EN["내 피부는 어떤 제형일까?"].replace(" is ", " is<br>");
const line = EN["질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요."];
const pretendard = resolve(root, "node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css");

const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
await page.setContent(`<!doctype html><style>
  ${fontFaces(pretendard, "Card", title + line)}
  * { margin: 0; box-sizing: border-box; }
  main { position: relative; width: 1024px; height: 500px; overflow: hidden; background: ${colour("tex-dew")}; color: ${colour("ink")}; font-family: Card; }
  img { position: absolute; width: 760px; left: 470px; top: -120px; }
  svg { position: absolute; left: 64px; top: 56px; }
  div { position: absolute; left: 64px; bottom: 56px; }
  h1 { font-size: 78px; font-weight: 800; line-height: 1.02; letter-spacing: -0.045em; }
  p { margin-top: 20px; font-size: 27px; font-weight: 500; }
</style><main><img src="${texture}"><svg viewBox="0 0 80 32" height="46" fill="none" stroke="${colour("ink")}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${wordmark}</svg>
<div><h1>${title}</h1><p>${line}</p></div></main>`);
await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((img) => img.decode())]));
await sharp(await page.screenshot()).removeAlpha().png({ compressionLevel: 9 }).toFile(resolve(output, "feature-graphic-1024x500.png"));
await page.close();

// ── Phone screenshots, 1080 x 2160 ──────────────────────────────────────────
const survey = { type: "복합성", concerns: ["모공", "건조"], category: "세럼", budget: 999999, avoid: ["향료"], feel: { bare: 1, noon: 2, react: 1 } };
const SCREENS = [
  { name: "phone-01-home", path: "/" },
  { name: "phone-02-scan", path: "/scan" },
  { name: "phone-03-report", path: "/report", step: "0" },
  { name: "phone-04-routine", path: "/report", step: "2" },
];
for (const lang of ["ko", "en"]) {
  for (const { name, path, step } of SCREENS) {
    const context = await browser.newContext({ viewport: { width: 360, height: 720 }, deviceScaleFactor: 3, serviceWorkers: "block" });
    // The wording comes from ARU's own templates, never from an AI provider.
    await context.addInitScript(
      ([lang, step, survey]) => {
        localStorage.setItem("aru.lang", lang);
        if (step === undefined) return;
        sessionStorage.setItem("gyeol_survey", survey);
        sessionStorage.setItem("aru_report_step_v1", step);
      },
      [lang, step, JSON.stringify(survey)],
    );
    const tab = await context.newPage();
    await tab.goto(base + path, { waitUntil: "networkidle" });
    await tab.evaluate(() => document.fonts.ready.then(() => true));
    await tab.waitForTimeout(600);
    const file = resolve(output, lang === "en" ? "en" : "", `${name}.png`);
    await sharp(await tab.screenshot()).removeAlpha().png({ palette: true, colours: 256, effort: 10 }).toFile(file);
    await context.close();
  }
}
await browser.close();
console.log(`Wrote the Play images to ${output}`);
