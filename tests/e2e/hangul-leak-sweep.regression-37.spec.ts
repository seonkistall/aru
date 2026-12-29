import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tIn } from "@/lib/i18n/server";
import { SKIN_LABELS, confidenceLabel, headlineFor, narrativeFor, overallFor, type Bucket, type SkinLevel } from "@/lib/skin";
import { SKUS, type Category } from "@/lib/skus";
import { TEXTURE_KEYS } from "@/lib/texture-type";
import { CATEGORIES } from "@/lib/survey-start";
import { expectQuizStep, openReportTab, quizAction } from "./support/quiz";

/**
 * Regression: Korean leaking into a non-Korean screen, checked by RENDERING every
 * user-facing screen and state rather than by reading source.
 *
 * Why rendering. `tests/i18n-coverage.test.ts` scans `t("…")` LITERALS, so a string
 * that is composed at runtime is invisible to it. Cycle 43 found `노출 여유 확인` on
 * `/report`'s first screen in en/ja/zh/ar for exactly that reason: `signalCheck`
 * (`lib/report-trust.ts`) builds `${signal.label} 확인` and the page passes the result
 * to `t()`. That class of defect only shows up on a laid-out page, and nothing had
 * swept the pages for it since.
 *
 * What this spec does. For each of `en`, `ja`, `zh`, `ar` at 360x800 it visits every
 * state below, collects every VISIBLE text node and every `aria-label` / `alt` /
 * `title` / `placeholder` containing Hangul (U+AC00–U+D7A3, U+1100–U+11FF,
 * U+3130–U+318F), and fails on anything not in ALLOWED below. `<details>` are forced
 * open before collecting, because their shut content is `display: none` and would
 * otherwise escape the sweep.
 *
 * FIXTURES ARE DERIVED, NOT TYPED OUT. Every reading is built from the shipped
 * producers — `SKIN_LABELS`, `headlineFor`, `narrativeFor`, `overallFor`,
 * `confidenceLabel` are imported, and `buildSignals`' four labels with their nine
 * details, the burst retake line and the two extra reads' label/value/note triples are
 * read out of `lib/skin.ts` at test time (the same trick
 * `tests/report-trust-chip-keys.test.ts` uses). Product names come from `SKUS`. A hand
 * written fixture is how a sweep reports a leak that the product cannot produce: the
 * first pass of this sweep did exactly that, and every one of its 192 hits was an
 * invented string. So a new signal detail, a new bucket label or a renamed SKU is
 * swept here without anyone remembering this file, and nothing is swept that the
 * product cannot show.
 *
 * COVERAGE OF THE READING STATES, stated as what it is: the six `/report` readings put
 * all NINE `SKIN_LABELS` values and all three `overallFor` values on screen; signals,
 * extras and confidence rotate across them so all four signals appear in both states,
 * `조명`'s third detail (`빛이 강해요`) appears, all three `톤 균일감` and all three
 * `T존 반사광` variants appear, and `retakeReasons` renders both the signal details and the
 * burst line.
 *
 * 2026-12 redesign. The screens are new, and so is one deliberate piece of Korean: every
 * product row shows the name printed on the pack in an element with `lang="ko"`
 * (`app/components/pack-name.tsx`), because the translated name matches nothing in a shop.
 * Those elements are left out of the leak list by element and checked the other way round:
 * each one has to be exactly `brand name` of a catalogue product, and a screen has to show
 * one per product row. Korean in a `lang="ko"` element that is not a pack name, and
 * Korean in an attribute anywhere, are still leaks. New states: the landing page for a
 * returning visitor and for an old mood link, the five quiz questions, the report's three
 * tabs, the comparison with a friend, the photo history, the product categories the
 * surveys here do not name, /log empty and full, /studio with a survey, and the eight
 * public type pages of the locale.
 *
 * NOT REACHABLE HERE, and so not swept: `/scan`'s own result card
 * (`app/scan/result-card.tsx`). `phase === "result"` follows a real capture and the
 * canvas `captureStream()` shim cannot produce a face — seeding `gyeol_reads` puts
 * `/scan` back on its intro screen, measured (28 text nodes counting script text, as
 * counted then; 466 characters, the same as a cold `/scan`). Its rows are the ones
 * `/report` renders in `CameraReading`, plus the full `retakeReasons` list where `/report`
 * shows the first three. Its heading is `reads.headline`, which since the redesign no
 * other screen shows, so the dictionaries are asked for the seven `headlineFor` branches
 * directly at the end of this file. `buildReportTrust`'s middle case (photo not used, no
 * retake asked) is not swept either: `retakeRecommendedFor` and `shouldApplyScan` share
 * their threshold, so no reading the product makes lands there. Also not swept: the LLM
 * `narrative`, which is returned only under `ko` (`localizedNarrative`, `lib/skin.ts`) and
 * filtered by `efficacyClean()` server-side, and `/ops`, `/eval` and `/pilot`, which are
 * research-mode screens and Korean by design.
 */

const LOCALES = ["en", "ja", "zh", "ar"] as const;
const HANGUL = /[가-힣ᄀ-ᇿ㄰-㆏]/;

/**
 * Hangul a non-Korean reader is ALLOWED to see anywhere. One entry, and it is the language
 * switcher's own name for Korean. Everything else ARU renders on a consumer screen is
 * meant to be translated, product names and brands included — the catalogue's Korean
 * names are dictionary keys and `lib/i18n/<lang>.ts` carries a romanised or translated
 * form for each. The pack name under a translated product name is not an entry here: it
 * is allowed in its own element only (PACK_NAMES below). An entry added here needs a
 * recorded decision named on its own line, not a judgement call made while fixing a red
 * run.
 */
const ALLOWED: Array<{ text: string; why: string }> = [
  {
    text: "한국어",
    // The decision is recorded in the dictionaries themselves: `"한국어": "한국어"` is
    // the value in ALL FOUR of lib/i18n/{en,ja,zh,ar}.ts — the only Hangul-bearing
    // value any of them carries. A language picker naming a language in that language is the endonym
    // convention every other row of this list follows (English / 日本語 / 中文 /
    // العربية), so translating it would make Korean the one row that does not.
    why: "the language switcher's endonym for Korean; same value in all four dictionaries",
  },
];

/** What a `lang="ko"` element may say: a product as its pack and Korean shops write it. */
const PACK_NAMES = new Set(SKUS.map((s) => `${s.brand} ${s.name}`));

// --- fixtures derived from the shipped producers ------------------------------------
const skin = readFileSync(resolve(__dirname, "../../lib/skin.ts"), "utf8");

const signalBlock = skin.slice(skin.indexOf("function buildSignals("), skin.indexOf("satisfies ConfidenceSignal[]"));
const SIGNAL_LABELS = [...signalBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
// `detail:` is a ternary per signal, so the details appear in source order per label:
// 조명 carries three (dark / blown / ok) and the other three carry two each.
const DETAILS_PER_LABEL: Record<string, string[]> = {};
{
  for (const [i, label] of SIGNAL_LABELS.entries()) {
    const next = i + 1 < SIGNAL_LABELS.length ? signalBlock.indexOf(`label: "${SIGNAL_LABELS[i + 1]}"`) : signalBlock.length;
    const own = signalBlock.slice(signalBlock.indexOf(`label: "${label}"`), next);
    DETAILS_PER_LABEL[label] = [...own.matchAll(/"([^"]*[가-힣][^"]*)"/g)].map((m) => m[1]).filter((s) => !SIGNAL_LABELS.includes(s));
  }
}
const BURST_REASON = /retakeReasons\.push\("([^"]+)"\)/.exec(skin)![1];

const extrasBlock = skin.slice(skin.indexOf("const toneEven: SkinExtraRead"), skin.indexOf("const overall = overallFor("));
const toneSrc = extrasBlock.slice(0, extrasBlock.indexOf("const gloss"));
const glossSrc = extrasBlock.slice(extrasBlock.indexOf("const gloss"));
const uniq = (src: string, key: "label" | "value" | "note") =>
  [...new Set([...src.matchAll(new RegExp(`${key}: (?:[^"\\n]*\\? )?"([^"]+)"`, "g"))].map((m) => m[1]))];
const TONE_LABEL = uniq(toneSrc, "label")[0];
const GLOSS_LABEL = uniq(glossSrc, "label")[0];
const TONE_VALUES = uniq(toneSrc, "value");
const TONE_NOTES = uniq(toneSrc, "note");
const GLOSS_VALUES = uniq(glossSrc, "value");
const GLOSS_NOTES = uniq(glossSrc, "note");

const bucket = (attr: "oil" | "redness" | "pores", level: SkinLevel): Bucket => ({ value: SKIN_LABELS[attr][level], level, calm: level === 0 });
const signalSet = (state: "ok" | "fail" | "bright") =>
  SIGNAL_LABELS.map((label, i) => {
    const details = DETAILS_PER_LABEL[label];
    // Per signal the ternary lists the FAILING detail first and the passing one last.
    if (state === "ok") return { label, ok: true, detail: details[details.length - 1] };
    if (state === "bright" && i === 0) return { label, ok: false, detail: details[1] };
    return { label, ok: false, detail: details[0] };
  });
const extrasSet = (i: number) => [
  { label: TONE_LABEL, value: TONE_VALUES[i % TONE_VALUES.length], calm: i % 2 === 0, note: TONE_NOTES[i % TONE_NOTES.length] },
  { label: GLOSS_LABEL, value: GLOSS_VALUES[i % GLOSS_VALUES.length], calm: i % 2 === 1, note: GLOSS_NOTES[i % GLOSS_NOTES.length] },
];

type ReadsFixture = ReturnType<typeof readsFor>;
function readsFor(oil: SkinLevel, redness: SkinLevel, pores: SkinLevel, i: number) {
  const o = bucket("oil", oil);
  const r = bucket("redness", redness);
  const p = bucket("pores", pores);
  // Three confidences so all three `confidenceLabel` values and both `overallFor`
  // non-retake branches are reached, and the `< 0.58` branch (재촬영 권장) too.
  const confidence = [0.41, 0.72, 0.91][i % 3];
  const signalState = (["fail", "ok", "bright"] as const)[i % 3];
  const signals = signalSet(signalState);
  const retakeReasons = signalState === "ok" ? [BURST_REASON] : [...signals.filter((s) => !s.ok).map((s) => s.detail), BURST_REASON];
  return {
    oil: o,
    pores: p,
    redness: r,
    overall: overallFor(o, r, p, confidence),
    headline: headlineFor(o, r, p),
    narrative: narrativeFor(o, r, p),
    confidence,
    confidenceLabel: confidenceLabel(confidence),
    retakeRecommended: signalState !== "ok",
    retakeReasons,
    signals,
    source: (["vision-api", "roi-calibrated", "ml-model"] as const)[i % 3],
    raw: {},
    extras: extrasSet(i),
  };
}
// All nine SKIN_LABELS values, and one reading per headlineFor branch:
//   (2,2,2) redness>=2 · (2,0,1) oil>=2 && pores>=1 · (2,0,0) oil>=2
//   (0,0,2) pores>=2   · (1,1,1) redness 1 · (1,0,1) pores 1 · (0,0,0) nothing
const READS: ReadsFixture[] = [
  readsFor(2, 2, 2, 0),
  readsFor(2, 0, 1, 1),
  readsFor(2, 0, 0, 2),
  readsFor(0, 0, 2, 0),
  readsFor(1, 1, 1, 1),
  readsFor(0, 0, 0, 2),
  readsFor(1, 0, 1, 0),
];
const scanFor = (reads: ReadsFixture) => ({
  oil: reads.oil.level,
  redness: reads.redness.level,
  pores: reads.pores.level,
  confidence: reads.confidence,
  retakeRecommended: reads.retakeRecommended,
  source: reads.source,
});

// The quiz stores `feel` beside the answers; records from before the 2026-12 redesign have
// none, and both are still in people's browsers.
const SURVEY_PLAIN = { type: "지성", concerns: ["모공"], budget: 39000, avoid: [], category: "토너", feel: { bare: 3, noon: 2, react: 0 } };
const SURVEY_NOTE = { type: "민감성", concerns: ["붉은기", "건조"], budget: 19000, avoid: ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"], category: "크림" };
const SURVEY_MANY = { type: "복합성", concerns: ["모공", "블랙헤드", "붉은기", "건조", "유분"], budget: 999999, avoid: ["향료", "알코올"], category: "세럼", feel: { bare: 1, noon: 3, react: 1 } };
const SURVEY_DRY = { type: "건성", concerns: ["각질", "탄력", "민감"], budget: 29000, avoid: ["광물성오일"], category: "클렌저" };
const SURVEY_TROUBLE = { ...SURVEY_PLAIN, concerns: ["트러블"] };

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// Real catalogue entries, so the names `/checkin` and `/log` translate are names the
// product can actually store.
const sku = (id: string) => SKUS.find((s) => s.id === id)!;
const productUse = (weeks: number, id: string) => ({ id: `use-${id}`, sku_id: id, name: sku(id).name, confirmedUse: true, ts: Date.now() - weeks * WEEK_MS });
const USES_DUE2 = [productUse(2.5, "cr3")];
const USES_DUE4 = [productUse(4.5, "tn2")];
const USES_NOTDUE = [productUse(0.5, "sr1")];
const USES_MIX = [...USES_DUE2, ...USES_DUE4, ...USES_NOTDUE];
const CHECKINS_DONE = [{ id: "c2", sku_id: "cr3", week: 2, sat: 3, trouble: false, repurchase: true, ts: Date.now() }];

const LAST_RESULT = { survey: SURVEY_PLAIN, scan: null, reads: null, ts: Date.now() };
// Eight weeks in a row, this one included, with every answer of every question in them.
const LOG = Array.from({ length: 8 }, (_, i) => ({ base: "dew", shine: i % 3, thirst: (i + 1) % 3, quick: (i + 2) % 3, ts: Date.now() - i * WEEK_MS }));
// Typed by the visitor, so any script is theirs to use. One started today: the chart opens
// on this week, and only then names the products started in it.
const SHELF = [
  { id: "own-1", name: "Green tea serum", ts: Date.now() - 3 * WEEK_MS },
  { id: "own-2", name: "Rice toner", ts: Date.now() },
];
const SCANS = [0, 1, 2].map((level) => ({ oil: level, redness: level, pores: level, confidence: 0.9, ts: Date.now() - (2 - level) * 3 * DAY_MS }));

const FAKE_CAMERA = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d")!;
  let tick = 0;
  const paint = () => {
    tick += 1;
    context.fillStyle = "#c98b6b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = `rgb(${210 + (tick % 8)}, 176, 152)`;
    context.beginPath();
    context.ellipse(320, 240, 130, 170, 0, 0, Math.PI * 2);
    context.fill();
  };
  paint();
  setInterval(paint, 100);
  const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(10);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => stream } });
};

const COLLECT = `(() => {
  const H = /[\\uAC00-\\uD7A3\\u1100-\\u11FF\\u3130-\\u318F]/;
  const visible = (el) => {
    let n = el;
    while (n && n.nodeType === 1) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
      n = n.parentElement;
    }
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    return !r || r.width > 0 || r.height > 0;
  };
  const pathOf = (el) => {
    const parts = [];
    let n = el;
    while (n && n.nodeType === 1 && parts.length < 6) {
      let p = n.tagName.toLowerCase();
      if (n.getAttribute && n.getAttribute("data-testid")) p += "[" + n.getAttribute("data-testid") + "]";
      parts.unshift(p);
      n = n.parentElement;
    }
    return parts.join(">");
  };
  let opened = 0;
  for (let pass = 0; pass < 4; pass += 1) {
    const shut = Array.from(document.querySelectorAll("details:not([open])"));
    if (!shut.length) break;
    for (const d of shut) { d.setAttribute("open", ""); opened += 1; }
  }
  const hits = [];
  // The pack names: read whole and by element, and left out of the text walk below. Only an
  // element inside the body counts, so a page that turned Korean exempts nothing.
  const packs = [];
  for (const el of Array.from(document.querySelectorAll('body [lang="ko"]'))) {
    if (visible(el)) packs.push({ path: pathOf(el), text: (el.textContent || "").trim() });
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.nodeValue || "").trim();
    if (!text || !H.test(text)) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    const tag = parent.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "noscript" || tag === "title") continue;
    if (!visible(parent) || parent.closest('body [lang="ko"]')) continue;
    hits.push({ kind: "text", tag, path: pathOf(parent), text });
  }
  for (const attr of ["aria-label", "alt", "title", "placeholder"]) {
    for (const el of Array.from(document.querySelectorAll("[" + attr + "]"))) {
      const v = el.getAttribute(attr) || "";
      if (!H.test(v)) continue;
      if (!visible(el)) continue;
      hits.push({ kind: attr, tag: el.tagName.toLowerCase(), path: pathOf(el), text: v });
    }
  }
  const rows = Array.from(document.querySelectorAll('[data-testid="product-card"], [data-testid="care-product"]')).filter(visible).length;
  // Text outside script, style, noscript, template and title, visible or not. The RSC
  // payload Next inlines as <script> text is not on the page, and how many blocks it is
  // split into changes with the Next version: "/checkin not yet due" counted 17 text nodes
  // on 16.2.9 and 13 on 16.4.6, 10 of them outside <script> in both, and fell under its
  // floor of 15 (cycle 123).
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, TITLE: 1 };
  let nodes = 0;
  const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w2.nextNode()) {
    const parent = w2.currentNode.parentElement;
    if (parent && SKIP[parent.tagName.toUpperCase()]) continue;
    if ((w2.currentNode.nodeValue || "").trim()) nodes += 1;
  }
  return {
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    hits,
    packs,
    rows,
    opened,
    nodes,
    chars: (document.body.innerText || "").replace(/\\s+/g, "").length,
  };
})()`;

type Hit = { kind: string; tag: string; path: string; text: string };
type Collected = { lang: string; dir: string; hits: Hit[]; packs: Array<Pick<Hit, "path" | "text">>; rows: number; opened: number; nodes: number; chars: number };
type State = {
  name: string;
  /** `{locale}` is the locale under test: the type pages have one address per language. */
  path: string;
  /** A string value is stored as it is, anything else as JSON. */
  store?: Array<[string, string, unknown]>;
  drive?: (p: import("@playwright/test").Page) => Promise<void>;
  /** Something only this state has on screen. The floor below cannot tell two full screens
   *  of one address apart: the report's products tab once stood in for its first tab. */
  shows?: string;
  /**
   * The floor a render has to clear for the sweep to have looked at anything, counted on
   * text outside script, style, noscript, template and title (COLLECT). Until cycle 123
   * the count included the RSC payload Next inlines as <script> text. Cycle 123 measured
   * every state that way in all four locales (each locale gave the same count) and lowered
   * every floor above that count less max(1, round(10%)) to exactly that; floors already
   * below it were left alone. The 2026-12 redesign replaced every screen, so every floor
   * was measured again and set by the same rule: the lowest of the four counts less
   * max(1, round(10%)).
   */
  minNodes: number;
};

/**
 * How long the non-empty text-node count has to hold still before a render counts as
 * finished. See `settle`.
 */
const SETTLE_QUIET_MS = 250;

/**
 * Wait for the RENDER to stop changing, instead of for the network to go quiet.
 *
 * This spec used to wait `networkidle` and then sleep a flat 300 ms on every one of its
 * 172 renders. Timed phase by phase here on 2026-09-29 (cycle 54), over those 172
 * renders that pair cost 110,395 ms and 53,060 ms against a `page.goto` of 60,229 ms, a
 * `document.fonts` wait of 5,245 ms and a collect of 6,309 ms — i.e. more wall clock
 * than loading the pages they were waiting behind, and 53% of the 306,244 ms the state
 * loop spent in total. Neither wait is what the sweep needs. `networkidle` is a 500 ms
 * quiet period by construction and answers a question about sockets; a flat sleep
 * answers nothing at all.
 *
 * What the sweep needs is that the locale chunk has landed (`html[lang]` is the locale
 * under test — `lib/i18n.tsx` remounts the whole subtree when it does), that the fonts
 * are in (a swap changes the boxes `visible()` measures), and that the page has stopped
 * adding text, because text is what the sweep reads. The last one is the real guard and
 * it is STRICTER than the sleep it replaces: a render that is still adding nodes never
 * satisfies it, where 300 ms of sleep would collect whatever had arrived by then. It
 * watches the COUNT, not the text, so a string that keeps updating does not hold it
 * open.
 *
 * Failure is swallowed exactly as the two waits it replaces swallowed theirs: the
 * `lang`, `dir` and `minNodes` assertions in the sweep are what report a page that never
 * rendered, and they name the state.
 */
async function settle(page: import("@playwright/test").Page, minNodes: number, lang?: string) {
  await page
    .waitForFunction(
      ([expected, min, quiet]) => {
        // The same rendered-text count COLLECT asserts on: script, style, noscript,
        // template and title text is not on the page.
        const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TITLE"]);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n = 0;
        while (walker.nextNode()) {
          const parent = walker.currentNode.parentElement;
          if (parent && skip.has(parent.tagName.toUpperCase())) continue;
          if ((walker.currentNode.nodeValue || "").trim()) n += 1;
        }
        const w = window as unknown as { __aruSettle?: { n: number; since: number } };
        const now = Date.now();
        const seen = (w.__aruSettle ??= { n: -1, since: now });
        if (n !== seen.n) {
          seen.n = n;
          seen.since = now;
          return false;
        }
        if (expected !== null && document.documentElement.lang !== expected) return false;
        if (document.fonts.size === 0 || document.fonts.status !== "loaded") return false;
        return n >= (min as number) && now - seen.since >= (quiet as number);
      },
      [lang ?? null, minNodes, SETTLE_QUIET_MS] as const,
      { timeout: 20_000, polling: 50 },
    )
    .catch(() => {});
}

type Page = import("@playwright/test").Page;

const tab = (index: 0 | 1 | 2) => async (p: Page) => {
  // Forget the pre-click count first (supervisor, cycle 54 review). `settle` keeps its
  // last count on `window`, and a tab swap keeps the same window: if the first poll after
  // the click still sees the old panel's count, the old "held still since" timestamp
  // would let it return at once and the sweep would read the panel it just left. With
  // the state cleared, the count has to hold for a full SETTLE_QUIET_MS after the click.
  await p.evaluate(() => { delete (window as unknown as { __aruSettle?: unknown }).__aruSettle; });
  await openReportTab(p, index);
  // Was a flat 600 ms. A step tab swaps one panel for another, so the same
  // count-holds-still test says when the swap is done, and says it sooner.
  await settle(p, 1);
};

/** From question 1 to question `to`, by answering. */
const quizTo = (to: number, chips = 0) => async (p: Page) => {
  const answers = p.locator("main").getByRole("group").getByRole("button");
  for (let at = 1; at < to; at += 1) {
    await expectQuizStep(p, at);
    await (at <= 3 ? answers.nth(at % 3) : quizAction(p)).click();
  }
  await expectQuizStep(p, to);
  for (let i = 0; i < chips; i += 1) await answers.nth(i).click();
};

const reportStore = (reads: ReadsFixture, survey: unknown): Array<[string, string, unknown]> => [
  ["session", "gyeol_reads", reads],
  ["session", "gyeol_scan", scanFor(reads)],
  ["session", "gyeol_survey", survey],
];
/** The same levels as a usable reading: rotation slot 1 is signals ok, confidence 0.72. */
const usable = (reads: ReadsFixture) => readsFor(reads.oil.level as SkinLevel, reads.redness.level as SkinLevel, reads.pores.level as SkinLevel, 1);

const STATES: State[] = [
  { name: "/", path: "/", minNodes: 29 },
  { name: "/ returning", path: "/", store: [["local", "aru_last_result", LAST_RESULT]], shows: '[data-testid="return-banner"]', minNodes: 32 },
  { name: "/ returning, week logged", path: "/", store: [["local", "aru_last_result", LAST_RESULT], ["local", "aru_skin_log_v1", LOG]], shows: '[data-primary-action="report"]', minNodes: 31 },
  { name: "/scan intro", path: "/scan", minNodes: 8 },
  {
    name: "/scan ready",
    path: "/scan",
    minNodes: 18,
    drive: async (p) => {
      await p.getByTestId("scan-start").click({ timeout: 10_000 });
      await p.locator("main [data-quality-checklist]").waitFor({ state: "visible", timeout: 30_000 });
      const boxes = p.locator('main input[type="checkbox"]');
      for (let i = 0; i < (await boxes.count()); i += 1) await boxes.nth(i).check({ timeout: 5000 });
      await p.waitForTimeout(1200);
    },
  },
];
// Mood links from before the redesign are still in people's chats, and the line they show
// is composed at runtime. Three links carry all nine labels. The query keeps each one a
// full page load: the hash is read once, on arrival.
for (const level of [0, 1, 2]) {
  STATES.push({ name: `/ mood link ${level}`, path: `/?link=${level}#m=${String(level).repeat(3)}`, shows: '[data-testid="shared-mood"]', minNodes: 31 });
}
for (const [step, minNodes] of [[1, 8], [2, 9], [3, 8], [4, 18], [5, 13]]) {
  STATES.push({ name: `/survey question ${step}`, path: "/survey", drive: quizTo(step), minNodes });
}
STATES.push(
  { name: "/survey question 4, chips pressed", path: "/survey", drive: quizTo(4, 3), minNodes: 18 },
  { name: "/survey question 5, chips pressed", path: "/survey", drive: quizTo(5, 3), minNodes: 13 },
);
// The three things question 4 can say about a photo: what it picked, that it showed little,
// and that it was set aside.
for (const [tag, reads] of [["picked", usable(READS[0])], ["little", usable(READS[5])], ["set aside", READS[0]]] as const) {
  STATES.push({ name: `/survey photo ${tag}`, path: "/survey", store: [["session", "gyeol_reads", reads], ["session", "gyeol_scan", scanFor(reads)]], drive: quizTo(4), shows: 'main a[href="/scan"]', minNodes: 20 });
}
// The report's first tab over the six readings: this is where the reading itself renders.
for (const [i, reads] of READS.entries()) {
  STATES.push({ name: `/report reads${i} type`, path: "/report", store: reportStore(reads, SURVEY_PLAIN), shows: '[data-testid="camera-reading"]', minNodes: 65 });
}
// The readings above with i % 3 !== 1 ask for a retake and are set aside. The same levels
// once more as usable readings, on the tab whose reasons and basis then name them.
for (const [i, reads] of READS.entries()) {
  if (i % 3 === 1) continue;
  STATES.push({ name: `/report reads${i} usable products`, path: "/report", store: reportStore(usable(reads), SURVEY_PLAIN), drive: tab(1), minNodes: 109 });
}
// Products and routine over the survey shapes that change what they render: the budget
// note, the avoid list, the relaxed note and the routine's hero products.
for (const [tag, survey, reads, products, routine] of [
  ["plain", SURVEY_PLAIN, READS[0], 109, 53],
  ["note+avoid", SURVEY_NOTE, READS[1], 49, 50],
  ["many", SURVEY_MANY, READS[3], 110, 53],
  ["dry", SURVEY_DRY, READS[4], 47, 53],
] as const) {
  STATES.push(
    { name: `/report ${tag} products`, path: "/report", store: reportStore(reads, survey), drive: tab(1), minNodes: products },
    { name: `/report ${tag} routine`, path: "/report", store: reportStore(reads, survey), drive: tab(2), minNodes: routine },
  );
}
// The four kinds no survey above names, reached the way a visitor does. A mask pack's
// volume once leaked its Korean counter past this sweep because nothing here opened one
// (tests/catalogue-volume-locale.test.ts).
const CATEGORY_CHIPS: Array<[Category, number]> = [["에센스", 45], ["선크림", 105], ["마스크팩", 84], ["아이크림", 84]];
for (const [category, minNodes] of CATEGORY_CHIPS) {
  STATES.push({
    name: `/report ${category} products`,
    path: "/report",
    store: [["session", "gyeol_survey", { ...SURVEY_MANY, avoid: [] }]],
    minNodes,
    drive: async (p) => {
      await tab(1)(p);
      const chip = p.locator(".chip-scroll").getByRole("button").nth(CATEGORIES.indexOf(category));
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await settle(p, 1);
    },
  });
}
for (const [step, minNodes] of [[0, 41], [1, 108], [2, 53]] as const) {
  STATES.push({
    name: `/report survey only, tab ${step}`,
    path: "/report",
    store: [["session", "gyeol_survey", SURVEY_PLAIN]],
    drive: step > 0 ? tab(step) : undefined,
    shows: `[role="tab"][aria-selected="true"]:nth-child(${step + 1})`,
    minNodes,
  });
}
STATES.push(
  { name: "/report with a friend's type", path: "/report", store: [["session", "gyeol_survey", SURVEY_PLAIN], ["session", "aru_friend_type_v1", "balm"]], shows: '[data-testid="shared-shelf"]', minNodes: 57 },
  { name: "/report with photo history", path: "/report", store: [...reportStore(READS[1], SURVEY_PLAIN), ["local", "aru_scan_history_v1", SCANS]], shows: 'main [role="img"]', minNodes: 70 },
  {
    name: "/report product started",
    path: "/report",
    store: [["session", "gyeol_survey", SURVEY_PLAIN]],
    minNodes: 108,
    drive: async (p) => {
      await tab(1)(p);
      const start = p.getByTestId("product-card").locator("button");
      for (let i = 0; i < (await start.count()); i += 1) await start.nth(i).click({ timeout: 5000 });
      for (let i = 0; i < (await start.count()); i += 1) await expect(start.nth(i)).toBeDisabled();
    },
  },
  { name: "/care plain", path: "/care", store: reportStore(READS[0], SURVEY_PLAIN), minNodes: 44 },
  { name: "/care note+avoid", path: "/care", store: [["session", "gyeol_survey", SURVEY_NOTE]], minNodes: 27 },
  { name: "/care many", path: "/care", store: [["session", "gyeol_survey", SURVEY_MANY]], minNodes: 44 },
  { name: "/care breakouts", path: "/care", store: [["session", "gyeol_survey", SURVEY_TROUBLE]], shows: 'main a[href="#care-clinic"]', minNodes: 46 },
  {
    name: "/care merchants expanded",
    path: "/care",
    store: [["session", "gyeol_survey", SURVEY_PLAIN]],
    minNodes: 63,
    drive: async (p) => {
      const toggles = p.locator("main button[aria-controls]");
      for (let i = 0; i < (await toggles.count()); i += 1) await toggles.nth(i).click({ timeout: 5000 });
      await p.waitForTimeout(400);
    },
  },
  { name: "/care no survey", path: "/care", minNodes: 8 },
  { name: "/checkin due 2주", path: "/checkin", store: [["local", "gyeol_purchases", USES_DUE2]], minNodes: 19 },
  { name: "/checkin due 4주", path: "/checkin", store: [["local", "gyeol_purchases", USES_DUE4]], minNodes: 19 },
  { name: "/checkin not yet due", path: "/checkin", store: [["local", "gyeol_purchases", USES_NOTDUE]], minNodes: 10 },
  { name: "/checkin already answered", path: "/checkin", store: [["local", "gyeol_purchases", USES_DUE2], ["local", "gyeol_checkins", CHECKINS_DONE]], minNodes: 13 },
  { name: "/checkin empty", path: "/checkin", minNodes: 12 },
  {
    // The save path, and the 사용 중 / 2주차 / 4주차 badges in one render. Only the
    // pills inside `main` are clicked: the language switcher is a button too, and
    // clicking it switches the locale out from under the sweep.
    name: "/checkin answered here",
    path: "/checkin",
    store: [["local", "gyeol_purchases", USES_MIX]],
    // Shorter than the unanswered render: a saved-feedback line replaces the pill rows.
    minNodes: 18,
    drive: async (p) => {
      const pills = p.locator("main button[aria-pressed]");
      for (let i = 0; i < (await pills.count()); i += 1) await pills.nth(i).click({ timeout: 5000 });
      await p.waitForTimeout(300);
      // First one each time: a saved card takes its own button away.
      const save = p.locator("main button.btn-ink:enabled");
      while (await save.count()) {
        const left = await save.count();
        await save.first().click({ timeout: 5000 });
        await expect(save).toHaveCount(left - 1);
      }
    },
  },
  { name: "/log no result", path: "/log", shows: 'main a[href="/survey"]', minNodes: 13 },
  { name: "/log first week", path: "/log", store: [["local", "aru_last_result", LAST_RESULT]], shows: 'main [role="group"]', minNodes: 23 },
  {
    name: "/log full",
    path: "/log",
    store: [["local", "aru_last_result", LAST_RESULT], ["local", "aru_skin_log_v1", LOG], ["local", "aru_shelf_v1", SHELF], ["local", "gyeol_purchases", USES_MIX]],
    shows: '[data-testid="before-after"]',
    minNodes: 72,
  },
  {
    name: "/log editing this week",
    path: "/log",
    store: [["local", "aru_last_result", LAST_RESULT], ["local", "aru_skin_log_v1", LOG]],
    minNodes: 33,
    drive: async (p) => {
      await p.getByTestId("week-result").getByRole("button").click({ timeout: 5000 });
      await expect(p.getByTestId("week-result")).toHaveCount(0);
      // One answer of three: pressed, and not saved.
      await p.locator("main").getByRole("group").first().getByRole("button").first().click();
    },
  },
  { name: "/studio no survey", path: "/studio", shows: 'main a[href="/survey"]', minNodes: 3 },
  // The share and save buttons are deliberately not clicked: one starts a browser download
  // and the other a canvas render, and neither is a text state.
  { name: "/studio story", path: "/studio", store: [["session", "gyeol_survey", SURVEY_MANY]], shows: 'main [role="group"] [aria-pressed="true"]', minNodes: 15 },
  {
    name: "/studio post, from a scan",
    path: "/studio",
    store: reportStore(READS[1], SURVEY_DRY),
    minNodes: 15,
    drive: async (p) => {
      const post = p.locator("main").getByRole("group").getByRole("button").nth(1);
      await post.click({ timeout: 5000 });
      await expect(post).toHaveAttribute("aria-pressed", "true");
    },
  },
  { name: "/privacy", path: "/privacy", store: [["local", "gyeol_purchases", USES_MIX], ["local", "gyeol_checkins", CHECKINS_DONE], ["local", "aru_skin_log_v1", LOG], ["session", "gyeol_reads", READS[0]], ["session", "gyeol_survey", SURVEY_PLAIN]], minNodes: 44 },
  {
    name: "/privacy asking before it deletes",
    path: "/privacy",
    minNodes: 48,
    drive: async (p) => {
      await p.locator("#delete button").click({ timeout: 5000 });
      await expect(p.locator("#delete button")).toHaveCount(2);
    },
  },
  { name: "/unsubscribe no token", path: "/unsubscribe", minNodes: 6 },
  { name: "/unsubscribe with token", path: "/unsubscribe?token=sweep-not-a-real-token", minNodes: 5 },
  { name: "/guide/toner-for-oily-skin", path: "/guide/toner-for-oily-skin", minNodes: 64 },
  { name: "/guide/serum-for-combination-skin", path: "/guide/serum-for-combination-skin", minNodes: 76 },
  ...TEXTURE_KEYS.map((key) => ({ name: `/t ${key}`, path: `/t/{locale}/${key}`, minNodes: 37 })),
  { name: "/t from a friend", path: "/t/{locale}/dew?via=friend", store: [["local", "aru_last_result", LAST_RESULT]], shows: '[data-primary-action="compare"]', minNodes: 37 },
  { name: "not-found", path: "/definitely-not-a-page", minNodes: 4 },
  {
    // The language switcher collapsed shows only the ACTIVE locale's label, so its
    // Korean row is invisible on every state above. Opened, it is the one place a
    // non-Korean reader sees Hangul outside a pack name — which is why ALLOWED has an
    // entry and why this state exists to exercise it rather than leaving the entry
    // untested.
    name: "language switcher open",
    path: "/",
    minNodes: 33,
    drive: async (p) => {
      await p.locator('button[aria-label="Language"]').click({ timeout: 10_000 });
      await p.locator('[role="listbox"]').waitFor({ state: "visible", timeout: 10_000 });
      await p.waitForTimeout(300);
    },
  },
);

/**
 * ONE TEST PER LOCALE, RUN SERIALLY, and that is a measurement and not an oversight.
 * Sweeping the four locales CONCURRENTLY inside one test (four contexts against the one
 * dev server, since `playwright.mobile.config.ts` pins `workers: 1` so that the geometry
 * and timing specs are never run beside each other) was tried here on 2026-09-29 and
 * REJECTED: it changes what the sweep sees. `/scan ready` rendered 41 non-empty text
 * nodes (script text included, as counted then) in every locale serially and only 23
 * with four MediaPipe runtimes competing for the same four cores, and that state took 30,263 ms instead of 5,761. A gate that
 * sweeps fewer strings when the box is busy is worse than a slow one, so the cost came
 * out of the waits above instead.
 */
for (const locale of LOCALES) {
  test(`no Korean leaks into any ${locale} screen`, async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const expectedLang = locale === "zh" ? "zh-CN" : locale;
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    await context.addInitScript((l) => { try { localStorage.setItem("aru.lang", l as string); } catch {} }, locale);
    await context.addInitScript(FAKE_CAMERA);
    const page = await context.newPage();
    await page.goto("/");

    // An allowlist entry that carries no Hangul cannot be absorbing a hit, so it is
    // either dead or a widening of the check by accident.
    for (const entry of ALLOWED) {
      expect(entry.text, `allowlist entry ${JSON.stringify(entry.text)} has no Hangul in it`).toMatch(HANGUL);
      expect(entry.why.length, `allowlist entry ${JSON.stringify(entry.text)} has no reason recorded`).toBeGreaterThan(20);
    }

    const leaks: string[] = [];
    let renders = 0;
    let packNames = 0;
    for (const state of STATES) {
      // Storage is same-origin, so one page serves every state.
      await page.evaluate(
        (entries) => {
          for (const key of Object.keys(localStorage)) if (key !== "aru.lang") localStorage.removeItem(key);
          sessionStorage.clear();
          // Two states in a row can share an address, and the browser hands the entry's
          // state on to the second: /report would open on the first one's tab.
          history.replaceState(null, "");
          for (const [store, key, value] of entries as Array<[string, string, unknown]>) {
            (store === "local" ? localStorage : sessionStorage).setItem(key, typeof value === "string" ? value : JSON.stringify(value));
          }
        },
        state.store ?? [],
      );
      const started = Date.now();
      await page.goto(state.path.replace("{locale}", locale), { timeout: 45_000 });
      // The floor is the POST-drive one, so a driven state cannot use it here: `/scan
      // ready` loads `/scan`, which rendered 28 nodes (script text included, as counted then) against that state's floor of 30
      // until the drive starts the camera, and passing it in made `settle` sit out its
      // whole 20,000 ms timeout — measured, 24,387 ms for that state against 7,646 ms
      // before this change, while every other state got faster. For a driven state the
      // stability, locale and font checks are the whole wait; `minNodes` is asserted
      // after the drive either way.
      await settle(page, state.drive ? 1 : state.minNodes, expectedLang);
      if (state.drive) await state.drive(page);
      if (state.shows) await expect(page.locator(state.shows).first(), `${state.name} is not on screen`).toBeVisible();

      const out = (await page.evaluate(([src]) => eval(src as string), [COLLECT] as const)) as Collected;
      renders += 1;
      console.log(
        `[hangul] ${locale} | ${state.name} | nodes=${out.nodes} chars=${out.chars} detailsOpened=${out.opened} hangulHits=${out.hits.length} packNames=${out.packs.length} ms=${Date.now() - started}`,
      );
      // The locale has to still be the one under test — a drive step that taps the
      // language switcher would otherwise turn the whole page Korean and the sweep
      // would call it a product defect.
      expect(out.lang, `${state.name}: the page is no longer in ${locale}`).toBe(expectedLang);
      expect(out.dir).toBe(locale === "ar" ? "rtl" : "ltr");
      // Assert the state actually RENDERED. A route that answered with a skeleton or
      // an empty <main> has no Hangul in it and would pass the leak check for free.
      expect(out.nodes, `${state.name}: only ${out.nodes} non-empty text nodes rendered`).toBeGreaterThanOrEqual(state.minNodes);

      // One pack name per product row, and nothing but pack names marked as Korean.
      expect(out.packs, `${state.name}: ${out.rows} product rows`).toHaveLength(out.rows);
      packNames += out.packs.length;
      for (const pack of out.packs) {
        if (!PACK_NAMES.has(pack.text)) leaks.push(`${locale} ${state.name}: [lang=ko, not a pack name] ${pack.path} :: ${pack.text}`);
      }
      for (const hit of out.hits) {
        if (ALLOWED.some((a) => a.text === hit.text)) continue;
        leaks.push(`${locale} ${state.name}: [${hit.kind}] <${hit.tag}> ${hit.path} :: ${hit.text}`);
      }
    }
    console.log(`[hangul] ${locale}: ${renders} renders, ${leaks.length} leaks`);
    expect(renders, "every state should have been rendered").toBe(STATES.length);
    expect(packNames, "the pack-name exemption was never exercised").toBeGreaterThan(0);
    expect(leaks, `Korean rendered to a ${locale} reader:\n${leaks.join("\n")}`).toEqual([]);
    await context.close();
  });
}

test("the headline of /scan's result card has a translation for every reading", () => {
  const headlines = new Set(READS.map((reads) => headlineFor(reads.oil, reads.redness, reads.pores)));
  expect(headlines.size).toBe(7);
  for (const locale of LOCALES) {
    for (const headline of headlines) expect(tIn(locale, headline), `${locale}: ${headline}`).not.toMatch(HANGUL);
  }
});
