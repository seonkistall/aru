import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPersonResult, clearTabData, DEVICE_DATA_KEY, DEVICE_DATA_KEYS } from "@/lib/device-data";
import { currentType } from "@/lib/current-type";
import { loadLastResult, nextStamp, saveLastResult } from "@/lib/last-result";
import { textureType } from "@/lib/texture-type";
import { recommend, scanIsRecent, type RecoResult, type Survey } from "@/lib/recommend";
import { clearSessionFallback, pageIsStale, sessionGet, sessionSet, tabIsCurrent, tabIsStale } from "@/lib/session-store";
import Report from "@/app/report/page";
import Care from "@/app/care/page";
import SurveyPage from "@/app/survey/page";
import PilotPage from "@/app/pilot/page";

/**
 * A returning visitor in a fresh tab has no survey in sessionStorage, so /report and /care
 * fall back to the result saved in localStorage (`aru_last_result`). They used to RENDER
 * that record and never hand it to the tab session, while every screen after them reads
 * the session only. So:
 *
 *   - after following the report's own scan nudge and scanning, coming back to /report
 *     found the session still without a survey, went down the same fallback, and showed
 *     the same report: the scan just taken was ignored;
 *   - /survey, which restores answers from the session survey only, came back empty;
 *   - with a camera reading saved days ago and a new scan today, /report and /care showed
 *     the old reading (on /report, beside a history strip labelling the newest scan "오늘").
 *
 * The same steps with the survey submitted in this tab work, because the session holds
 * it. The fix hands the saved survey to the session, and the saved reading only when the
 * session holds none (a scan from this tab wins), then reads it back through the same
 * session path. That path mirrors the result into `aru_last_result`, so it now does so
 * only when the content changed: a plain open of an old report writes nothing to
 * localStorage, as the old fallback did not. With the saved reading goes the marker
 * that the saved answers already absorbed its scan hint, so /survey does not re-press a
 * concern the visitor had unpressed and submitted (found by the cycle 117 review).
 *
 * The pages are driven through a minimal hook runtime: `useState` hands back its initial
 * value and records every setter call, effects run once after the render, as on mount.
 * The loaders are not exported (a page module may export only what Next.js allows), so
 * the view each page settles on is read from the setter calls.
 *
 * Found by the cycle 117 bug hunt.
 */

const runtime = vi.hoisted(() => ({ effects: [] as Array<() => unknown>, sets: [] as unknown[] }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const effect = (fn: () => unknown) => void runtime.effects.push(fn);
  return {
    ...actual,
    useState: (initial: unknown) => [
      typeof initial === "function" ? (initial as () => unknown)() : initial,
      (value: unknown) => void runtime.sets.push(value),
    ],
    useEffect: effect,
    useLayoutEffect: effect,
    useRef: (current: unknown) => ({ current }),
    useMemo: (make: () => unknown) => make(),
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }) }));

// Analytics writes to the same stores this test reads back; nothing here is about it.
vi.mock("@/lib/funnel", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/funnel")>()),
  recordPageView: () => null,
  recordFunnelEvent: () => null,
}));

type View = { survey: Survey; reads: unknown; result: RecoResult };

const SURVEY: Survey = { type: "복합성", concerns: ["모공", "붉은기"], budget: 29000, avoid: ["향료"], category: "세럼" };

function reads(oil: [string, number], pores: [string, number], redness: [string, number], headline: string) {
  const bucket = ([value, level]: [string, number]) => ({ value, level, calm: level === 0, confidence: 0.82 });
  return {
    oil: bucket(oil),
    pores: bucket(pores),
    redness: bucket(redness),
    overall: bucket(["균형 관리 필요", Math.max(oil[1], pores[1], redness[1])]),
    headline,
    narrative: "",
    confidence: 0.82,
    confidenceLabel: "보통",
    retakeRecommended: false,
    retakeReasons: [],
    signals: [{ label: "조명", ok: true, detail: "분석하기 좋은 밝기예요" }],
    source: "roi-calibrated",
    extras: [],
  };
}

// Saved three days ago: an oily reading.
const OLD_SCAN = { oil: 2, redness: 1, pores: 1, confidence: 0.82, retakeRecommended: false, source: "roi" };
const OLD_READS = reads(["유분 많음", 2], ["결 약간 보임", 1], ["붉은기 약간", 1], "T존 유분과 피부결을 함께 볼게요");
// Taken in this tab today: a calm one, so the picks differ from the old reading's.
const NEW_SCAN = { oil: 0, redness: 0, pores: 0, confidence: 0.9, retakeRecommended: false, source: "roi" };
const NEW_READS = reads(["유분 적음", 0], ["결 매끈", 0], ["붉은기 낮음", 0], "전반적으로 안정적인 피부예요");

const DAY = 86_400_000;
const NOW = Date.now();
const OLD_TS = NOW - 3 * DAY;
// The next test taken, in another tab.
const NEWER: Survey = { type: "건성", concerns: ["건조"], budget: 999999, avoid: ["향료"], category: "크림", at: NOW - DAY, hintFor: "" };

let local: Map<string, string>;
let session: Map<string, string>;

function store(values: Map<string, string>) {
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  };
}

beforeEach(() => {
  clearSessionFallback();
  local = new Map();
  session = new Map();
  vi.stubGlobal("localStorage", store(local));
  vi.stubGlobal("sessionStorage", store(session));
  vi.stubGlobal("document", { referrer: "" });
  vi.stubGlobal("window", { localStorage: store(local), sessionStorage: store(session), location: { pathname: "/" },
    history: { state: null, replaceState: () => {} }, addEventListener: () => {}, removeEventListener: () => {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearSessionFallback();
});

function saveResult(record: { survey: Survey; scan: unknown; reads: unknown; ts: number }) {
  local.set(DEVICE_DATA_KEY.lastResult, JSON.stringify(record));
}

function scanInThisTab() {
  // The two keys `app/scan/use-capture-analysis.ts` writes on a finished scan.
  session.set(DEVICE_DATA_KEY.scan, JSON.stringify(NEW_SCAN));
  session.set(DEVICE_DATA_KEY.reads, JSON.stringify(NEW_READS));
}

/** One render, then the mount effects; returns the view the page put into state. */
function mount(Page: () => unknown): View | undefined {
  runtime.effects.length = 0;
  runtime.sets.length = 0;
  Page();
  for (const effect of runtime.effects.splice(0)) effect();
  return runtime.sets.find((value): value is View => typeof value === "object" && value !== null && "survey" in value && "result" in value);
}

function sessionJson(key: string) {
  const raw = session.get(key);
  return raw === undefined ? undefined : JSON.parse(raw);
}

describe.each([
  ["/report", Report],
  ["/care", Care],
] as const)("%s in a fresh tab, with a saved result", (_path, Page) => {
  it("uses a scan taken in this tab over a survey-only saved result", () => {
    saveResult({ survey: SURVEY, scan: null, reads: null, ts: OLD_TS });
    scanInThisTab();

    const view = mount(Page);

    expect(view?.reads).toEqual(NEW_READS);
    expect(view?.result.scanApplied).toBe(true);
    expect(view?.result.picks.map((pick) => pick.sku.id)).toEqual(recommend(SURVEY, NEW_SCAN).picks.map((pick) => pick.sku.id));
  });

  it("uses a scan taken in this tab over a reading saved days ago, and leaves it in the session", () => {
    saveResult({ survey: SURVEY, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    scanInThisTab();

    const view = mount(Page);

    expect(view?.reads).toEqual(NEW_READS);
    expect(view?.result.picks.map((pick) => pick.sku.id)).toEqual(recommend(SURVEY, NEW_SCAN).picks.map((pick) => pick.sku.id));
    expect(sessionJson(DEVICE_DATA_KEY.scan)).toEqual(NEW_SCAN);
    expect(sessionJson(DEVICE_DATA_KEY.reads)).toEqual(NEW_READS);
    // The saved answers never saw this tab's scan, so its hint is not marked absorbed.
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toBeUndefined();
  });

  it("hands the saved survey and reading to the session, which is all /survey restores from", () => {
    saveResult({ survey: SURVEY, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });

    const view = mount(Page);

    expect(view?.reads).toEqual(OLD_READS);
    expect(view?.result.picks.map((pick) => pick.sku.id)).toEqual(recommend(SURVEY, OLD_SCAN).picks.map((pick) => pick.sku.id));
    expect(sessionJson(DEVICE_DATA_KEY.survey)).toEqual(SURVEY);
    // Dated by the record it came with, so it is not taken for a photo from today.
    expect(sessionJson(DEVICE_DATA_KEY.scan)).toEqual({ ...OLD_SCAN, ts: OLD_TS });
    expect(sessionJson(DEVICE_DATA_KEY.reads)).toEqual(OLD_READS);
  });

  it("does not re-stamp the saved result when nothing changed, on the first open or the next", () => {
    saveResult({ survey: SURVEY, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    const before = local.get(DEVICE_DATA_KEY.lastResult);

    mount(Page);
    expect(local.get(DEVICE_DATA_KEY.lastResult)).toBe(before);
    // A language switch remounts the page, and a reload reads the session again; both
    // now go down the session path with the resumed values.
    mount(Page);
    expect(local.get(DEVICE_DATA_KEY.lastResult)).toBe(before);
  });

  it("writes nothing to the session when there is no saved result", () => {
    expect(mount(Page)).toBeUndefined();
    expect([...session.keys()]).toEqual([]);
  });
});

describe("/report mirrors a result that did change", () => {
  it("saves the saved survey combined with this tab's scan, stamped now", () => {
    saveResult({ survey: SURVEY, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    scanInThisTab();

    mount(Report);

    const saved = JSON.parse(local.get(DEVICE_DATA_KEY.lastResult) ?? "null");
    expect(saved).toMatchObject({ survey: SURVEY, scan: NEW_SCAN, reads: NEW_READS });
    expect(saved.ts).toBeGreaterThan(Date.now() - DAY);
  });
});

describe("/survey after a fresh-tab resume", () => {
  // Submitted in an earlier tab with 유분 unpressed although the photo flagged it; the
  // saved record keeps that choice beside the scan.
  const UNPRESSED: Survey = { type: "건성", concerns: ["건조"], budget: 29000, avoid: [], category: "세럼" };

  it.each([
    ["/report", Report],
    ["/care", Care],
  ] as const)("keeps the restored answers as submitted after %s resumed them", (_path, Page) => {
    saveResult({ survey: UNPRESSED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    mount(Page);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual({ hintFor: "유분,붉은기,모공" });

    runtime.effects.length = 0;
    runtime.sets.length = 0;
    SurveyPage();
    for (const effect of runtime.effects.splice(0)) effect();

    // The answers come back from the session, and the hint is not unioned in again:
    // that union is the page's one functional setConcerns call.
    expect(runtime.sets).toContainEqual(["건조"]);
    expect(runtime.sets.some((value) => typeof value === "function")).toBe(false);
  });
});

describe("/survey looked at before the fresh-tab resume", () => {
  // What /survey writes on a mere look, before anything is tapped.
  const GLANCE = { type: null, concerns: [], category: null, budget: null, avoid: [], hintFor: null };
  const SUBMITTED: Survey = { type: "건성", concerns: ["건조"], budget: 29000, avoid: ["향료"], category: "세럼" };

  function surveyAfter(Page: () => unknown) {
    mount(Page);
    runtime.effects.length = 0;
    runtime.sets.length = 0;
    SurveyPage();
    for (const effect of runtime.effects.splice(0)) effect();
    return runtime.sets;
  }

  // Found by the cycle 120 bug hunt: the look left an all-empty draft, the resume kept
  // it, and /survey applied it over the resumed survey, clearing 건조 and 향료 and
  // pressing the saved scan's hint again.
  it("keeps the submitted answers when the saved result has a scan", () => {
    saveResult({ survey: SUBMITTED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(GLANCE));
    const sets = surveyAfter(Report);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual({ hintFor: "유분,붉은기,모공" });
    expect(sets).toContainEqual(["건조"]);
    expect(sets).toContainEqual(["향료"]);
    expect(sets).not.toContainEqual([]);
    expect(sets.some((value) => typeof value === "function")).toBe(false);
  });

  it("keeps the submitted answers when the saved result has no scan", () => {
    saveResult({ survey: SUBMITTED, scan: null, reads: null, ts: OLD_TS });
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(GLANCE));
    const sets = surveyAfter(Care);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toBeUndefined();
    expect(sets).toContainEqual(["건조"]);
    expect(sets).toContainEqual(["향료"]);
    expect(sets).not.toContainEqual([]);
  });

  // From the cycle 120 review: with a calm or set-aside scan in this tab the look writes
  // hintFor "" rather than null, and with a flagged one it writes the hint's own concerns.
  it("treats the look's draft as untouched when this tab's scan flags nothing", () => {
    saveResult({ survey: SUBMITTED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    scanInThisTab();
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ ...GLANCE, hintFor: "" }));
    const sets = surveyAfter(Report);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toBeUndefined();
    expect(sets).toContainEqual(["건조"]);
    expect(sets).toContainEqual(["향료"]);
    expect(sets).not.toContainEqual([]);
  });

  it("treats the look's draft as untouched when this tab's scan pressed its own hint", () => {
    saveResult({ survey: SUBMITTED, scan: null, reads: null, ts: OLD_TS });
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(OLD_SCAN));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(OLD_READS));
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ ...GLANCE, concerns: ["유분", "붉은기", "모공"], hintFor: "유분,붉은기,모공" }));
    const sets = surveyAfter(Report);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toBeUndefined();
    expect(sets).toContainEqual(["향료"]);
    expect(sets).not.toContainEqual([]);
  });

  it("keeps a draft whose hinted chips the visitor unpressed", () => {
    saveResult({ survey: SUBMITTED, scan: null, reads: null, ts: OLD_TS });
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(OLD_SCAN));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(OLD_READS));
    const unpressed = { ...GLANCE, hintFor: "유분,붉은기,모공" };
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(unpressed));
    mount(Report);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual(unpressed);
  });

  // What the quiz leaves when only question 1 was answered: no concerns and no avoid list,
  // because neither question has been on screen.
  it("keeps the submitted concerns and avoid list under a draft that stopped at question 2", () => {
    saveResult({ survey: SUBMITTED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    const started = { bare: 1, noon: null, react: null, hintFor: null, step: 1 };
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(started));
    const sets = surveyAfter(Report);
    // The answer stays, and the reading the saved answers were made with is marked absorbed.
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual({ ...started, hintFor: "유분,붉은기,모공" });
    expect(sets).toContainEqual({ bare: 1, noon: null, react: null });
    expect(sets).toContainEqual(["건조"]);
    expect(sets).toContainEqual(["향료"]);
    expect(sets).not.toContainEqual([]);
  });

  it("leaves a typed draft alone when there is no hint to mark", () => {
    saveResult({ survey: SUBMITTED, scan: null, reads: null, ts: OLD_TS });
    const typed = { ...GLANCE, type: "지성", concerns: ["모공"] };
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(typed));
    mount(Care);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual(typed);
  });

  it("leaves a draft the visitor typed into alone", () => {
    saveResult({ survey: SUBMITTED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    const typed = { ...GLANCE, type: "지성", concerns: ["모공"] };
    session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify(typed));
    mount(Report);
    expect(sessionJson(DEVICE_DATA_KEY.surveyDraft)).toEqual(typed);
  });
});

/** The /survey mount effect, with the setter calls it made. */
function openSurvey(): unknown[] {
  runtime.effects.length = 0;
  runtime.sets.length = 0;
  SurveyPage();
  for (const effect of runtime.effects.splice(0)) effect();
  return runtime.sets;
}

describe("/survey opened first in a fresh tab", () => {
  const FEEL = { bare: 1, noon: 2, react: 0 } as const;
  const SAVED: Survey = { type: "복합성", concerns: ["모공"], budget: 29000, avoid: ["향료"], category: "크림", feel: FEEL, at: OLD_TS, hintFor: "" };

  // It read the session only, so a retake from a bookmark or a shared link started with an
  // empty avoid list and no price limit, and the new result then replaced the saved one.
  it("starts from the saved answers", () => {
    saveResult({ survey: SAVED, scan: null, reads: null, ts: OLD_TS });
    const sets = openSurvey();
    expect(sets).toContainEqual(FEEL);
    expect(sets).toContainEqual(["모공"]);
    expect(sets).toContainEqual(["향료"]);
    expect(sets).toContainEqual({ category: "크림", budget: 29000 });
  });

  it("starts empty when nothing is saved, and writes nothing", () => {
    openSurvey();
    expect(session.has(DEVICE_DATA_KEY.survey)).toBe(false);
  });

  // The sentence says the photo's concerns were selected. After "test, then photo" the
  // answers never took them in, and the marker claimed that they had.
  it("selects what a photo taken after the test showed, as the sentence says", () => {
    const today = Date.now() - 60_000;
    saveResult({ survey: { ...SAVED, at: today - 60_000 }, scan: { ...OLD_SCAN, ts: today }, reads: OLD_READS, ts: today });
    const sets = openSurvey();
    expect(sets).toContainEqual(["모공", "유분", "붉은기"]);
  });

  it("does not select again what the answers had already taken in", () => {
    const today = Date.now() - 60_000;
    saveResult({ survey: { ...SAVED, hintFor: "유분,붉은기,모공" }, scan: { ...OLD_SCAN, ts: today }, reads: OLD_READS, ts: today });
    expect(openSurvey()).toContainEqual(["모공"]);
  });

  // A photo from days ago came back with the saved result, pressed its concerns on today's
  // answers and moved today's type.
  it("gives no hint from a photo taken days ago", () => {
    saveResult({ survey: SAVED, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    const sets = openSurvey();
    expect(sets).toContainEqual(["모공"]);
    expect(sets.some((value) => typeof value === "object" && value !== null && "text" in value)).toBe(false);
  });
});

describe("a tab left open on an older result", () => {
  const OLDER: Survey = { type: "지성", concerns: ["유분"], budget: 29000, avoid: [], category: "토너", at: NOW - 2 * DAY, hintFor: "" };

  it.each([
    ["/report", Report],
    ["/care", Care],
  ] as const)("shows the newer one on %s and does not save the older over it", (_path, Page) => {
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify({ ...OLD_SCAN, ts: NOW - 2 * DAY }));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(OLD_READS));
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    const before = local.get(DEVICE_DATA_KEY.lastResult);
    const view = mount(Page);
    expect(view?.survey).toEqual(NEWER);
    // The photo went with the older answers.
    expect(view?.reads).toBeNull();
    expect(local.get(DEVICE_DATA_KEY.lastResult)).toBe(before);
  });

  it("keeps a photo taken in this tab after the newer answers", () => {
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify({ ...NEW_SCAN, ts: NOW }));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(NEW_READS));
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    const view = mount(Report);
    expect(view?.survey).toEqual(NEWER);
    expect(view?.reads).toEqual(NEW_READS);
    expect(JSON.parse(local.get(DEVICE_DATA_KEY.lastResult) ?? "null")).toMatchObject({ survey: NEWER, scan: NEW_SCAN });
  });

  it("refuses to save the older result even when asked to, and still saves a refined newer one", () => {
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    saveLastResult({ survey: { ...OLDER, budget: 19000 }, scan: null, reads: null, ts: NOW });
    expect(loadLastResult()?.survey).toEqual(NEWER);
    saveLastResult({ survey: { ...NEWER, budget: 19000 }, scan: null, reads: null, ts: NOW });
    expect(loadLastResult()?.survey.budget).toBe(19000);
  });

  it("is what the weekly log counts from too", () => {
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    expect(currentType()).toBe(textureType(NEWER).key);
    expect(currentType()).not.toBe(textureType(OLDER).key);
  });

  it("names the type /report shows when this tab also holds a photo taken since", () => {
    const survey = { ...NEWER, feel: { bare: 1, noon: 1, react: 0 } } as Survey;
    const shiny = { ...OLD_SCAN, ts: NOW };
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(shiny));
    saveResult({ survey, scan: null, reads: null, ts: NOW - DAY });
    const shown = textureType(survey, shiny).key;
    expect(shown).not.toBe(textureType(survey).key);
    expect(currentType()).toBe(shown);
  });

  it("takes over a photo and a price limit another tab added to the same test", () => {
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
    saveResult({ survey: { ...OLDER, budget: 19000, edited: NOW }, scan: { ...NEW_SCAN, ts: NOW - DAY }, reads: NEW_READS, ts: NOW });
    const before = local.get(DEVICE_DATA_KEY.lastResult);
    const view = mount(Report);
    expect(view?.survey.budget).toBe(19000);
    expect(view?.reads).toEqual(NEW_READS);
    expect(local.get(DEVICE_DATA_KEY.lastResult)).toBe(before);
  });

  it("keeps that photo when a chip is tapped here before the page was opened again", () => {
    saveResult({ survey: OLDER, scan: { ...NEW_SCAN, ts: NOW - DAY }, reads: NEW_READS, ts: NOW - DAY });
    saveLastResult({ survey: { ...OLDER, budget: 19000, edited: NOW }, scan: null, reads: null, ts: NOW });
    expect(loadLastResult()).toMatchObject({ survey: { budget: 19000 }, scan: NEW_SCAN, reads: NEW_READS });
  });

  it("does not let a change to the old answers outrank a newer test", () => {
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    saveLastResult({ survey: { ...OLDER, budget: 19000, edited: NOW }, scan: null, reads: null, ts: NOW });
    expect(loadLastResult()?.survey).toEqual(NEWER);
  });

  it("drops a test half filled before the newer answers, and keeps one filled since", () => {
    const draft = { bare: 3, noon: 2, react: 0, concerns: [], avoid: [], hintFor: null, step: 4 };
    for (const [at, kept] of [[NOW - 2 * DAY + 1, false], [undefined, false], [NOW, true]] as const) {
      session.set(DEVICE_DATA_KEY.survey, JSON.stringify(OLDER));
      session.set(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ ...draft, at }));
      saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
      mount(Report);
      expect(session.has(DEVICE_DATA_KEY.surveyDraft), String(at)).toBe(kept);
    }
  });

  it("does not add a photo from before the newer test to it, in a tab that never took the test", () => {
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify({ ...OLD_SCAN, ts: NOW - 6 * DAY }));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(OLD_READS));
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW - DAY });
    expect(mount(Report)?.reads).toBeNull();
    expect(loadLastResult()?.scan).toBeNull();
  });

  it("does not date an old photo today for a tab open since before photos were dated", () => {
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(SURVEY));
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(OLD_SCAN));
    session.set(DEVICE_DATA_KEY.reads, JSON.stringify(OLD_READS));
    saveResult({ survey: SURVEY, scan: OLD_SCAN, reads: OLD_READS, ts: OLD_TS });
    const before = local.get(DEVICE_DATA_KEY.lastResult);
    mount(Report);
    expect(sessionJson(DEVICE_DATA_KEY.scan).ts).toBe(OLD_TS);
    expect(local.get(DEVICE_DATA_KEY.lastResult)).toBe(before);
  });
});

describe("a clock that was once ahead", () => {
  it("does not make every later test and change look older", () => {
    const ahead: Survey = { ...SURVEY, at: Date.now() + DAY };
    saveResult({ survey: ahead, scan: null, reads: null, ts: Date.now() + DAY });
    const at = nextStamp();
    saveLastResult({ survey: { ...SURVEY, type: "건성", at }, scan: null, reads: null, ts: Date.now() });
    expect(loadLastResult()?.survey.type).toBe("건성");
    saveLastResult({ survey: { ...SURVEY, type: "건성", at, budget: 19000, edited: nextStamp() }, scan: null, reads: null, ts: Date.now() });
    expect(loadLastResult()?.survey.budget).toBe(19000);
  });

  it("does not make a photo taken since look older", () => {
    const now = Date.now();
    const ahead: Survey = { ...SURVEY, at: now + 2 * DAY, edited: now + 2 * DAY };
    const taken = { ...NEW_SCAN, ts: now };
    // A new tab: the photo joins the saved answers.
    saveResult({ survey: ahead, scan: null, reads: null, ts: now + 2 * DAY });
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(taken));
    mount(Report);
    expect(loadLastResult()?.scan).toEqual(taken);
    // The same tab: it takes the place of the photo before it.
    saveResult({ survey: ahead, scan: { ...OLD_SCAN, ts: now + 2 * DAY }, reads: OLD_READS, ts: now + 2 * DAY });
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(ahead));
    session.set(DEVICE_DATA_KEY.scan, JSON.stringify(taken));
    mount(Report);
    expect(sessionJson(DEVICE_DATA_KEY.scan)).toEqual(taken);
    expect(loadLastResult()?.scan).toEqual(taken);
  });

  it("does not make a photo dated days ahead one of today", () => {
    const now = Date.now();
    expect(scanIsRecent({ ...NEW_SCAN, ts: now + 3 * DAY }, now)).toBe(false);
    expect(scanIsRecent({ ...NEW_SCAN, ts: now + 1000 }, now)).toBe(true);
  });
});

describe("a tab that was away while everything was deleted", () => {
  it("shows nothing and saves nothing back", () => {
    sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(SURVEY));
    expect(mount(Report)?.survey).toEqual(SURVEY);
    expect(loadLastResult()?.survey).toEqual(SURVEY);
    local.clear();
    expect(currentType()).toBeNull();
    expect(mount(Care)).toBeUndefined();
    expect(mount(Report)).toBeUndefined();
    expect(local.has(DEVICE_DATA_KEY.lastResult)).toBe(false);
  });

  it("drops a photo, a half test and a friend that no saved result went with", () => {
    sessionSet(DEVICE_DATA_KEY.scan, JSON.stringify({ ...NEW_SCAN, ts: NOW }));
    sessionSet(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ bare: 2, step: 1 }));
    sessionSet(DEVICE_DATA_KEY.friendType, "dew");
    expect(sessionGet(DEVICE_DATA_KEY.friendType)).toBe("dew");
    // Deleted in another tab, which has taken the test since: a result is there again.
    local.clear();
    local.set(DEVICE_DATA_KEY.deviceStart, String(Date.now() + 60_000));
    saveResult({ survey: NEWER, scan: null, reads: null, ts: NOW });
    expect(tabIsStale()).toBe(true);
    expect(sessionGet(DEVICE_DATA_KEY.scan)).toBeNull();
    expect(sessionGet(DEVICE_DATA_KEY.friendType)).toBeNull();
    // The next thing kept here takes the rest away.
    sessionSet(DEVICE_DATA_KEY.reportStep, "1");
    expect([...session.keys()].sort()).toEqual([DEVICE_DATA_KEY.reportStep, DEVICE_DATA_KEY.tabStart].sort());
    expect(tabIsStale()).toBe(false);
  });

  it("knows a page that was put aside in the same tab, and leaves what the tab took since", () => {
    sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(SURVEY));
    expect(pageIsStale()).toBe(false);
    // Another page of this tab deleted everything and finished a new test.
    local.set(DEVICE_DATA_KEY.deviceStart, "2");
    session.clear();
    session.set(DEVICE_DATA_KEY.tabStart, "2");
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(NEWER));
    expect(pageIsStale()).toBe(true);
    expect(tabIsStale()).toBe(false);
    expect(sessionJson(DEVICE_DATA_KEY.survey)).toEqual(NEWER);
  });

  it("does not take two tabs opened together on a first visit for a deletion", () => {
    sessionSet(DEVICE_DATA_KEY.friendType, "dew");
    const own = Number(session.get(DEVICE_DATA_KEY.tabStart));
    // The other tab wrote its time before it could see this one's, and its write landed last.
    local.set(DEVICE_DATA_KEY.deviceStart, String(own - 103));
    expect(tabIsStale()).toBe(false);
    expect(sessionGet(DEVICE_DATA_KEY.friendType)).toBe("dew");
    sessionSet(DEVICE_DATA_KEY.reportStep, "1");
    expect(sessionGet(DEVICE_DATA_KEY.friendType)).toBe("dew");
    expect(session.get(DEVICE_DATA_KEY.tabStart)).toBe(String(own - 103));
  });

  it("knows a page that only showed what the device held", () => {
    local.set(DEVICE_DATA_KEY.deviceStart, String(OLD_TS));
    saveResult({ survey: SURVEY, scan: null, reads: null, ts: OLD_TS });
    expect(currentType()).not.toBeNull();
    expect(pageIsStale()).toBe(false);
    local.clear();
    expect(pageIsStale()).toBe(true);
    // Nothing in this tab says it was kept since, so an earlier version's answers go too.
    expect(tabIsCurrent()).toBe(false);
  });

  it("reads its answers in a browser that takes a write and keeps nothing", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(SURVEY));
    expect(sessionGet(DEVICE_DATA_KEY.survey)).toBe(JSON.stringify(SURVEY));
  });

  it("keeps the answers of a browser that never saved them", () => {
    const refuses = { getItem: () => null, setItem: () => { throw new DOMException("full", "QuotaExceededError"); }, removeItem: () => {} };
    vi.stubGlobal("localStorage", refuses);
    session.set(DEVICE_DATA_KEY.survey, JSON.stringify(SURVEY));
    expect(mount(Report)?.survey).toEqual(SURVEY);
    expect(mount(Care)?.survey).toEqual(SURVEY);
    expect(currentType()).toBe(textureType(SURVEY).key);
  });
});

describe("handing the device on", () => {
  const FULL = () => {
    for (const { key, area } of DEVICE_DATA_KEYS) (area === "local" ? local : session).set(key, "x");
  };

  /** The press of a button on /pilot, found by its words in the rendered elements. */
  function press(label: string) {
    const find = (node: unknown): (() => void) | undefined => {
      if (Array.isArray(node)) return node.map(find).find(Boolean);
      const props = (node as { props?: { children?: unknown; onClick?: () => void } } | null)?.props;
      if (!props) return undefined;
      return props.children === label ? props.onClick : find(props.children);
    };
    const onClick = find(PilotPage());
    expect(onClick, label).toBeTypeOf("function");
    onClick?.();
  }

  it("drops the last participant's result when /pilot moves on to another, and not when it saves the same one again", () => {
    vi.stubGlobal("crypto", { randomUUID: () => "note" });
    const SAVE = "Save session and set active participant";
    saveResult({ survey: SURVEY, scan: null, reads: null, ts: OLD_TS });
    press(SAVE); // P001, the first one named here
    expect(loadLastResult()).toBeNull();
    saveResult({ survey: SURVEY, scan: null, reads: null, ts: OLD_TS });
    press(SAVE);
    expect(loadLastResult()?.survey).toEqual(SURVEY);
  });

  it("clears one person's result for the next participant and keeps the research records", () => {
    FULL();
    clearPersonResult();
    expect([...session.keys()]).toEqual([DEVICE_DATA_KEY.funnelSession]);
    // The weekly log as well: the home screen of the next one showed this one's week.
    for (const key of ["lastResult", "scanHistory", "skinLog", "shelf", "purchases", "checkins", "careIntents"] as const) {
      expect(local.has(DEVICE_DATA_KEY[key]), key).toBe(false);
    }
    for (const key of [DEVICE_DATA_KEY.labels, DEVICE_DATA_KEY.cropSamples, DEVICE_DATA_KEY.consentEvents, DEVICE_DATA_KEY.pilotNotes, DEVICE_DATA_KEY.pilotSession]) {
      expect(local.has(key), key).toBe(true);
    }
  });

  it("tells the other tabs, although the last participant had saved no result", () => {
    const calls: string[] = [];
    vi.stubGlobal("localStorage", { ...store(local), setItem: (key: string) => void calls.push(`set ${key}`), removeItem: (key: string) => void calls.push(`remove ${key}`) });
    clearPersonResult();
    expect(calls.filter((call) => call.endsWith(DEVICE_DATA_KEY.deviceStart))).toEqual([`set ${DEVICE_DATA_KEY.deviceStart}`, `remove ${DEVICE_DATA_KEY.deviceStart}`]);
  });

  it("clears everything this tab holds when another tab deleted the device's data", () => {
    FULL();
    clearTabData();
    expect([...session.keys()]).toEqual([]);
  });
});
