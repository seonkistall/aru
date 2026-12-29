"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { budgetLabel, inline, isSurvey, listed, paragraph, recommend, scanSignalConcerns, type RecoResult, type RoutineStep, type ScanReads, type Survey } from "@/lib/recommend";
import { recordFunnelEvent, recordPageView } from "@/lib/funnel";
import { isScanReads, isSkinReads, loadLastResult, nextStamp, saveLastResult } from "@/lib/last-result";
import { ProductCard } from "@/app/components/product-card";
import { ProductCompare } from "@/app/components/product-compare";
import { ScanHistoryStrip } from "@/app/components/scan-history-strip";
import { TypeAxes } from "@/app/components/type-axes";
import { SharedShelf } from "@/app/components/shared-shelf";
import { ArrowIcon, MoonIcon, ShareIcon, SunIcon } from "@/app/components/brand";
import { DrawnFace } from "@/app/components/drawn-face";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { SPOT, SPOTS, todaysPoint } from "@/lib/face-map";
import { localizedNarrative, type SkinReads } from "@/lib/skin";
import { ReengageOptIn } from "@/app/components/reengage-optin";
import { buildReportTrust } from "@/lib/report-trust";
import { getLang, t } from "@/lib/i18n/core";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionGet, sessionSet } from "@/lib/session-store";
import { resumeLastResult } from "@/lib/resume-last-result";
import { BUDGETS, CATEGORIES, offeredBudget } from "@/lib/survey-start";
import { textureType } from "@/lib/texture-type";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { friendType, typeShareUrl } from "@/lib/share-type";
import { createTapGuard } from "@/lib/tap-guard";
import { copyText } from "@/lib/copy-text";
import { jumpTo, REPORT_START_EVENT } from "@/lib/page-nav";
import type { Category } from "@/lib/skus";

function explain(attr: "oil" | "pores" | "redness", value: string): string {
  const messages: Record<string, string> = {
    "oil:유분 적음": "T존의 번들거림은 차분한 편이에요.",
    "oil:유분 약간": "T존에 은은한 유분감이 보여요.",
    "oil:유분 많음": "T존의 윤기가 비교적 도드라져 보여요.",
    "pores:결 매끈": "볼 쪽 결은 비교적 매끈해 보여요.",
    "pores:결 약간 보임": "볼 쪽 결이 조금 보이는 편이에요.",
    "pores:결 뚜렷": "볼 쪽 모공과 결이 도드라져 보여요.",
    "redness:붉은기 낮음": "붉은기는 낮게 보여요.",
    "redness:붉은기 약간": "볼 쪽에 옅은 붉은기가 있어요.",
    "redness:붉은기 뚜렷": "볼 쪽 붉은기가 눈에 띄는 편이에요.",
  };
  return messages[`${attr}:${value}`] ?? "";
}

/** What the camera noted, or "" when nothing stood out. */
function scanSignalText(reads: SkinReads): string {
  const parts: string[] = [];
  // The same thresholds recommend() applies (effectiveConcerns in lib/recommend.ts) and
  // /survey's scan hint names. Oil at level 1 used to be listed here although nothing
  // used it: the picks and routine for oil 1 are those for oil 0, and /survey had just
  // told the same visitor the photo showed little.
  if (reads.oil.level >= 2) parts.push(t("T존 유분"));
  if (reads.redness.level >= 1) parts.push(t("볼 붉은기"));
  if (reads.pores.level >= 1) parts.push(t("모공·결"));
  return listed(parts);
}

type InitialView = { survey: Survey; scan: ScanReads; reads: SkinReads | null; result: RecoResult };

function loadInitialView(): InitialView | null {
  if (typeof window === "undefined") return null;
  // Fresh tab session: fall back to the last saved result so a returning
  // visitor re-enters their report instead of being bounced to the survey.
  // Handed to the session and read back through it, not rendered from directly:
  // /survey reads its answers only from there, and a scan taken in this tab
  // has to reach this report (`lib/resume-last-result.ts`).
  if (!resumeLastResult()) return null;
  const raw = sessionGet(DEVICE_DATA_KEY.survey);
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  // The catch above only covers the parse. A value that PARSES to the wrong shape used
  // to go straight into recommend(), which throws at survey.concerns / survey.avoid
  // inside this mount effect — app/error.tsx then takes the page, commerce links and
  // all. Falling through to null lands on the path this page already has for "no survey".
  if (!isSurvey(parsed)) return null;
  const survey: Survey = { ...parsed, budget: offeredBudget(parsed.budget) };
  let scan: ScanReads = null;
  let reads: SkinReads | null = null;
  try {
    const scanRaw = sessionGet(DEVICE_DATA_KEY.scan);
    // Same hole again, one key over, and the one that does not announce itself: a
    // wrong-shaped `scan` does not throw, it makes `shouldApplyScan` true (it is a
    // truthiness test plus two optional fields), so the picks are the survey-only picks
    // and every reason on them opens "카메라에서 확인한 피부 특징과 ...". Structural
    // check, then fall back to no-scan, which is the copy this page already has.
    if (scanRaw) {
      const parsedScan: unknown = JSON.parse(scanRaw);
      if (isScanReads(parsedScan)) scan = parsedScan;
    }
  } catch {}
  try {
    const readsRaw = sessionGet(DEVICE_DATA_KEY.reads);
    // Same hole the survey read had, one key over: the catch covers the parse only, and
    // this page renders reads.oil.value / .pores / .redness / .overall and reads.signals
    // straight out of the store, so a value that PARSES to the wrong shape throws during
    // render and app/error.tsx takes the page — commerce links and all. A wrong shape
    // falls back to no-reads, which is the survey-only report this page already renders.
    if (readsRaw) {
      const parsedReads: unknown = JSON.parse(readsRaw);
      if (isSkinReads(parsedReads)) reads = parsedReads;
    }
  } catch {}

  // Mirror the inputs so this report survives the tab session (MAU re-entry). Only
  // when they differ from what is saved: a fresh tab now resumes the saved result
  // through this same path, and a plain open of it should write nothing to
  // localStorage, as the fallback it replaced did not.
  const stored = loadLastResult();
  if (!stored || JSON.stringify([stored.survey, stored.scan, stored.reads]) !== JSON.stringify([survey, scan, reads])) {
    saveLastResult({ survey, scan, reads, ts: Date.now() });
  }
  return { survey, scan, reads, result: recommend(survey, scan) };
}

const clock = () => Date.now();
// A second tap while the share sheet is opening would copy the link behind it and count the
// share twice. Module scope: a ref is lost when a language switch remounts the page.
const shareTapGuard = createTapGuard();

/** The step this browser-history entry shows, or null for an entry that has none yet. */
function historyStep(state: unknown): number | null {
  const step = (state as { aruStep?: unknown } | null)?.aruStep;
  return step === 0 || step === 1 || step === 2 ? step : null;
}

type ReportStep = "type" | "picks" | "routine";
const STEPS: ReportStep[] = ["type", "picks", "routine"];

/** 0-2, or 0 when nothing is stored or storage is unreadable. */
function readStoredStep(): number {
  try {
    const raw = sessionGet(DEVICE_DATA_KEY.reportStep);
    const n = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isInteger(n) && n >= 0 && n <= 2 ? n : 0;
  } catch {
    return 0;
  }
}

// The category row scrolls sideways and the pressed chip can start past its edge. Only
// the row moves: scrollIntoView would also pull the page back up to it. Module scope, so
// the ref runs when the pressed chip changes and not on every render.
function centreInRow(chip: HTMLElement | null) {
  const row = chip?.parentElement;
  if (!chip || !row) return;
  const gap = chip.getBoundingClientRect().left - row.getBoundingClientRect().left;
  row.scrollLeft += gap - (row.clientWidth - chip.clientWidth) / 2;
}

export default function Report() {
  const router = useRouter();
  // `initial` is the report as it was opened. `survey` and `result` follow the filters on
  // the products step.
  const [initial, setInitial] = useState<InitialView | null>(null);
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [result, setResult] = useState<RecoResult | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [shareState, setShareState] = useState<"idle" | "copied" | "failed">("idle");
  const [friend, setFriend] = useState<ReturnType<typeof friendType>>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  // The step whose heading takes focus, until the effect below has handled it.
  const navigatedTo = useRef<number | null>(null);

  function showStep(index: number) {
    setStepIndex(index);
    try {
      sessionSet(DEVICE_DATA_KEY.reportStep, String(index));
    } catch {
      // `sessionSet` keeps the step in memory when the store is blocked.
    }
  }

  useEffect(() => {
    // Device storage is client-only; reading it during the first render caused an SSR
    // hydration mismatch (React #418), so load after mount instead.
    /* eslint-disable react-hooks/set-state-in-effect */
    const next = loadInitialView();
    setInitial(next);
    setSurvey(next?.survey ?? null);
    setResult(next?.result ?? null);
    setFriend(friendType());
    // A language switch remounts the whole subtree (key={active} in lib/i18n.tsx), so the
    // open step is kept in the session and restored here.
    const opened = historyStep(window.history.state) ?? readStoredStep();
    setStepIndex(opened);
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Each entry carries its step, so Back on the products or the routine returns to the
    // type and not out of the report. Next.js keeps its own fields in the same object.
    window.history.replaceState({ ...window.history.state, aruStep: opened }, "");
    const onBack = (event: PopStateEvent) => {
      const step = historyStep(event.state);
      if (step === null) return;
      navigatedTo.current = step;
      showStep(step);
    };
    window.addEventListener("popstate", onBack);
    // The bar's own link to this page: back to the type, and the added entry goes with it.
    const onStart = () => {
      window.scrollTo({ top: 0 });
      if (window.history.state?.aruAdded) return window.history.back();
      window.history.replaceState({ ...window.history.state, aruStep: 0 }, "");
      navigatedTo.current = 0;
      showStep(0);
    };
    window.addEventListener(REPORT_START_EVENT, onStart);
    if (next) recordPageView("reco_viewed", { scanApplied: next.result.scanApplied, picks: next.result.picks.length });
    return () => {
      window.removeEventListener("popstate", onBack);
      window.removeEventListener(REPORT_START_EVENT, onStart);
    };
  }, []);

  useEffect(() => {
    // The note lies over the picture, so it leaves again. An address to copy by hand stays,
    // in a place of its own: on a small phone it covered the sentence under the type name.
    if (shareState !== "copied") return;
    const timer = setTimeout(() => setShareState("idle"), 6000);
    return () => clearTimeout(timer);
  }, [shareState]);

  useEffect(() => {
    if (!loaded) return;
    if (!initial) router.replace("/survey");
  }, [loaded, initial, router]);

  useEffect(() => {
    // The type page links here with #together. The section exists only once the stored
    // result is read, which is after the browser has looked for the target and given up.
    if (loaded && window.location.hash === "#together") document.getElementById("together")?.scrollIntoView();
  }, [loaded]);

  useEffect(() => {
    // Next, previous and Back replace the part of the screen focus was in, so it moves to
    // the heading, which names the new step. A step tab keeps focus on itself. Compared with
    // the step that was asked for, so page load, Strict Mode's second run and the
    // language-switch remount move nothing. No scroll: Back returns to where it was left.
    if (navigatedTo.current !== stepIndex) return;
    navigatedTo.current = null;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [stepIndex]);

  if (!loaded || !initial || !survey || !result) {
    return <main style={{ minHeight: "100svh" }} aria-busy={!loaded} />;
  }

  const { reads, scan } = initial;
  const cameraNote = result.scanApplied && reads ? scanSignalText(reads) : "";
  const texture = textureType(survey, scan);
  const copy = TEXTURE_COPY[texture.key];
  const step = STEPS[Math.min(stepIndex, STEPS.length - 1)];
  const stepTitles: Record<ReportStep, string> = { type: t("내 제형"), picks: t("제품"), routine: t("루틴") };

  const goStep = (next: number, focusHeading = false) => {
    const clamped = Math.max(0, Math.min(STEPS.length - 1, next));
    navigatedTo.current = focusHeading ? clamped : null;
    // Before the entry is added, because the browser returns Back to where this one was left.
    window.scrollTo({ top: 0 });
    if (clamped !== stepIndex) {
      // Leaving the type adds one entry, moving on from there replaces it, and returning to
      // the type takes it off again: Back is one press to the type and a second one out.
      const { history } = window;
      if (stepIndex === 0) history.pushState({ ...history.state, aruStep: clamped, aruAdded: true }, "");
      else if (clamped === 0 && history.state?.aruAdded) history.back();
      else history.replaceState({ ...history.state, aruStep: clamped }, "");
    }
    showStep(clamped);
  };

  // A tab row answers to the arrow keys, which follow the reading direction.
  const onTabKey = (event: React.KeyboardEvent<HTMLElement>) => {
    const ahead = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const behind = ahead === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
    const next = stepIndex + (event.key === ahead ? 1 : event.key === behind ? -1 : 0);
    if (next === stepIndex || next < 0 || next >= STEPS.length) return;
    event.preventDefault();
    goStep(next);
    (event.currentTarget.children[next] as HTMLElement).focus({ preventScroll: true });
  };

  const refine = (change: Partial<Pick<Survey, "category" | "budget">>) => {
    const next = { ...survey, ...change, edited: nextStamp() };
    setSurvey(next);
    setResult(recommend(next, scan));
    try {
      sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(next));
    } catch {}
    saveLastResult({ survey: next, scan, reads, ts: clock() });
  };

  const share = async () => {
    if (shareTapGuard("share")) return;
    const url = typeShareUrl(getLang(), texture.key);
    const text = t("내 피부는 {name}. {line}", { name: t(copy.name), line: t(copy.line) });
    setShareState("idle");
    if (navigator.share) {
      try {
        await navigator.share({ title: t("내 피부는 어떤 제형일까?"), text, url });
        recordFunnelEvent("share_clicked", { surface: "report_type", mode: "web-share" });
        return;
      } catch (error) {
        // Closing the sheet is a decision, not a failure.
        if ((error as Error).name === "AbortError") return;
      }
    }
    if (await copyText(`${text} ${url}`)) {
      setShareState("copied");
      recordFunnelEvent("share_clicked", { surface: "report_type", mode: "clipboard" });
    } else {
      setShareState("failed");
    }
  };

  // Some in-app browsers refuse both the share sheet and the clipboard, and would again a
  // moment later. The address itself is then the way out.
  const shareNote =
    shareState === "copied" ? (
      t("링크를 복사했어요. 원하는 곳에 붙여 넣어 주세요.")
    ) : shareState === "failed" ? (
      <>
        {t("이 브라우저에서는 복사가 안 돼요. 아래 주소를 길게 눌러 복사해 주세요.")}{" "}
        <span dir="ltr" style={{ display: "block", marginTop: 4, fontWeight: 600, overflowWrap: "anywhere", userSelect: "all", WebkitUserSelect: "all" }}>
          {typeShareUrl(getLang(), texture.key)}
        </span>
      </>
    ) : null;

  return (
    <main className="with-tabbar">
      <div className="under-header" style={{ background: step === "type" ? texBg(texture.key) : undefined, overflow: "hidden" }}>
        <div className="page" style={{ paddingBottom: 0 }}>
          <div role="tablist" aria-label={t("결과 단계")} className={step === "type" ? "tabs tabs-on-colour" : "tabs"} onKeyDown={onTabKey}>
            {STEPS.map((s, i) => (
              <button key={s} type="button" role="tab" aria-selected={i === stepIndex} onClick={() => goStep(i)}>
                {stepTitles[s]}
              </button>
            ))}
          </div>
          {step === "type" && (
            <div data-testid="type-reveal" style={{ paddingTop: 22, paddingBottom: 24 }}>
              <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)" }}>{t("내 피부는")}</p>
              <h1 ref={stepHeadingRef} tabIndex={-1} className="d1">{t(copy.name)}</h1>
              <p style={{ margin: "10px 0 0", fontSize: 18, lineHeight: 1.45, color: "var(--ink)" }}>{t(copy.line)}</p>
              {/* The picture gives way on a short screen (an iPhone with Safari's bars has 664px),
                  so both buttons stay above the tab bar. 452px is everything else at its tallest. */}
              <TextureImage k={texture.key} eager style={{ width: "min(88%, 400px, 100svh - 452px)", minWidth: 110, margin: "2px auto 6px", animation: "aru-press .6s cubic-bezier(.2,.7,.2,1)" }} />
              <div style={{ position: "relative" }}>
                {/* Laid over the picture, next to the button that was pressed: below the buttons
                    it would be behind the tab bar on the same screens. */}
                <p role="status" style={shareState === "failed" ? { ...toast, position: "static", margin: "0 auto 8px" } : shareNote ? toast : undefined}>{shareNote}</p>
                <button type="button" className="btn btn-ink" onClick={() => void share()}>
                  <ShareIcon size={20} /> {t("친구에게 보내기")}
                </button>
              </div>
              <button type="button" className="btn btn-paper" style={{ marginTop: 8 }} onClick={() => goStep(1, true)}>
                {t("나에게 맞는 제품 보기")} <ArrowIcon size={20} />
              </button>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 24 }}>
                {friend && <a href="#together" className="link" onClick={(event) => jumpTo(event, "together")}>{t("우리 둘 비교하기")}</a>}
                <Link href="/studio" className="link">{t("이미지로 저장하기")}</Link>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="page" style={{ paddingTop: 24 }}>
        {step === "type" && (
          <>
            <TypeAxes scores={texture.scores} />
            {texture.fromCamera.length > 0 && <p className="tiny" style={{ marginTop: 12 }}>{t("윤기와 반응에는 카메라에서 본 내용도 조금 반영했어요.")}</p>}
            <p className="body" style={{ marginTop: 22 }}>{t(copy.body)}</p>

            <section style={section}>
              <h2 className="d3">{t("이런 걸 찾아보세요")}</h2>
              <div className="chip-row" style={{ marginTop: 12 }}>
                {copy.likes.map((like) => (
                  <span key={like} style={{ ...tag, background: texBg(texture.key) }}>{t(like)}</span>
                ))}
              </div>
              <p className="body" style={{ marginTop: 14 }}>{t(copy.skip)}</p>
              <p className="body">{t(copy.tip)}</p>
            </section>

            {friend ? (
              <SharedShelf mine={texture.key} friend={friend} />
            ) : (
              <section style={section}>
                <h2 className="d3">{t("같이 써도 되는 제품이 있을까요?")}</h2>
                <p className="body" style={{ marginTop: 8 }}>{t("친구나 가족이 내 링크로 테스트하면, 둘이 하나만 사도 되는 제품 종류를 알려드려요.")}</p>
              </section>
            )}
            {/* The friend sees both types only after opening this visitor's link, so the one
                who was invited needs a way to send theirs back. */}
            <button type="button" className="btn btn-line" style={{ marginTop: 16 }} onClick={() => void share()}>
              <ShareIcon size={20} /> {friend ? t("내 결과도 친구에게 보내기") : t("친구에게 보내기")}
            </button>
            <p aria-hidden className="small" style={{ textAlign: "center", marginTop: shareNote ? 10 : 0 }}>{shareNote}</p>

            {reads ? (
              <CameraReading reads={reads} scanApplied={todaysPoint(scan) !== null} />
            ) : (
              <section style={section}>
                <h2 className="d3">{t("카메라로 한 번 더 볼 수 있어요")}</h2>
                <p className="body" style={{ marginTop: 8 }}>{t("카메라를 사용하면 유분, 붉은기, 피부결처럼 눈에 보이는 특징도 함께 살펴볼 수 있어요.")}</p>
                <Link href="/scan" className="btn btn-line" style={{ marginTop: 16 }}>{t("카메라로 피부 보기")}</Link>
              </section>
            )}
            <ScanHistoryStrip />

            <p className="small" style={{ marginTop: 40 }}>{t("화장품을 고를 때 참고하는 취향 분류예요. 피부 질환을 진단하지 않아요.")}</p>
            <Link href="/survey" className="link link-muted">{t("질문 다시 답하기")}</Link>
          </>
        )}

        {step === "picks" && (
          <>
            <h1 ref={stepHeadingRef} tabIndex={-1} className="d2">{t("{name} 피부에 맞춘 제품", { name: t(copy.name) })}</h1>
            <div role="group" aria-label={t("제품 종류")} className="chip-scroll" style={{ marginTop: 14 }}>
              {CATEGORIES.map((category: Category) => (
                <button
                  key={category}
                  type="button"
                  className="chip"
                  aria-pressed={survey.category === category}
                  ref={survey.category === category ? centreInRow : undefined}
                  onClick={() => refine({ category })}
                >
                  {t(category)}
                </button>
              ))}
            </div>
            {result.note && <p className="small" style={{ marginTop: 14 }}>{t(result.note)}</p>}
            {result.scanApplied && todaysPoint(scan) && <PhotoStrip scan={scan} />}

            {result.picks.length > 0 ? (
              <div style={{ marginTop: 18 }}>
                {result.picks.map((pick, i) => (
                  <ProductCard key={pick.sku.id} pick={pick} placement="report_product" first={i === 0} />
                ))}
                <p className="tiny">{t("제품 옆 이미지는 제형을 표현한 그림이에요. 실제 색과 포장은 판매처에서 확인해 주세요.")}</p>
              </div>
            ) : (
              // A stored survey can name a category the catalogue no longer ships.
              <section data-testid="report-picks-empty" style={{ marginTop: 24 }}>
                <p className="body">{t("이 종류에는 아직 보여드릴 제품이 없어요. 다른 종류를 골라 보세요.")}</p>
                <Link href="/survey" className="btn btn-ink" style={{ marginTop: 16 }}>{t("질문 다시 답하기")}</Link>
                <Link href="/care" className="btn btn-line" style={{ marginTop: 8 }}>{t("제품과 상담 정보 보기")}</Link>
              </section>
            )}

            {/* Under the products: above them it pushes the first shop button off the screen. */}
            {!scan && <PhotoStrip scan={null} />}

            <section style={section}>
              <h2 className="d3" id="budget-label">{t("가격대")}</h2>
              <div role="group" aria-labelledby="budget-label" className="chip-row" style={{ marginTop: 12 }}>
                {BUDGETS.map((b) => (
                  <button key={b.won} type="button" className="chip" aria-pressed={survey.budget === b.won} onClick={() => refine({ budget: b.won })}>
                    {t(b.label)}
                  </button>
                ))}
              </div>
            </section>

            {result.picks.length >= 2 && (
              <details style={section}>
                <summary style={summaryRow}>
                  <span className="d3">{t("추천 제품 비교")}</span>
                  <span className="aru-details-marker" aria-hidden />
                </summary>
                <div style={{ marginTop: 12 }}>
                  <ProductCompare picks={result.picks} avoiding={survey.avoid.length > 0} />
                </div>
              </details>
            )}

            <section style={section}>
              <h2 className="d3">{t("추천 기준")}</h2>
              <p className="body" style={{ marginTop: 8 }}>
                {paragraph([
                  t("피부 타입({type}), 고민({concerns}), 가격대({budget})를 보고 골랐어요. 한 종류에 최대 세 개만 보여드려요.", {
                    type: inline(survey.type),
                    concerns: listed(survey.concerns.map(inline)) || t("없음"),
                    budget: inline(budgetLabel(survey.budget)),
                  }),
                  ...(cameraNote ? [t("카메라에서 확인한 {signals}도 함께 참고했어요.", { signals: cameraNote })] : []),
                ])}
              </p>
              {survey.avoid.length > 0 && (
                <p className="small" style={{ marginTop: 8 }}>{t("제외 요청: {list}", { list: survey.avoid.map((item) => t(item)).join(" · ") })}</p>
              )}
            </section>
          </>
        )}

        {step === "routine" && (
          <>
            <h1 ref={stepHeadingRef} tabIndex={-1} className="d2">{t("오늘부터 가볍게 시작할 루틴")}</h1>
            <p className="body" style={{ marginTop: 8 }}>{t("아침 {am} · 저녁 {pm}단계", { am: result.routine.am.length, pm: result.routine.pm.length })}</p>
            <RoutineHalf label={t("아침")} steps={result.routine.am} half="am" />
            <RoutineHalf label={t("저녁")} steps={result.routine.pm} half="pm" />

            <section style={{ marginTop: 44, padding: "22px 20px", borderRadius: 14, background: texBg(texture.key) }}>
              <h2 className="d3">{t("다음 주에도 이대로일까요?")}</h2>
              <p style={{ margin: "8px 0 16px", fontSize: 15.5, lineHeight: 1.55, color: "var(--ink)" }}>{t("일주일에 한 번, 세 번만 누르면 이번 주 피부가 남아요. 루틴을 바꾼 뒤를 비교할 수 있어요.")}</p>
              <Link href="/log" className="btn btn-ink">{t("이번 주 피부 기록하기")}</Link>
            </section>

            {/* No survey answer goes with the opt-in; see app/api/reengage/subscribe/route.ts for what the reminder row holds. */}
            <ReengageOptIn />
            <Link href="/care" className="link" style={{ marginTop: 20 }}>{t("제품과 상담 정보 보기")}</Link>
          </>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 40 }}>
          {stepIndex > 0 ? (
            <button type="button" className="btn btn-quiet btn-sm" style={{ width: "auto" }} onClick={() => goStep(stepIndex - 1, true)}>
              {t("이전")}
            </button>
          ) : (
            <span />
          )}
          {stepIndex < STEPS.length - 1 && (
            <button type="button" className="btn btn-ink btn-sm" style={{ width: "auto" }} onClick={() => goStep(stepIndex + 1, true)}>
              {t("다음: {title}", { title: stepTitles[STEPS[stepIndex + 1]] })}
            </button>
          )}
        </div>
        <Link href="/privacy" className="link link-muted" style={{ marginTop: 16 }}>{t("개인정보와 동의")}</Link>
      </div>
    </main>
  );
}

const section: React.CSSProperties = { marginTop: 40 };
const tag: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 36, padding: "6px 13px", borderRadius: 8, fontSize: 15, fontWeight: 600, color: "var(--ink)" };
const toast: React.CSSProperties = { position: "absolute", bottom: "calc(100% + 8px)", insetInline: 0, zIndex: 1, width: "fit-content", margin: "0 auto", padding: "9px 14px", borderRadius: 10, background: "var(--paper)", color: "var(--ink)", fontSize: 14, lineHeight: 1.45, textAlign: "center" };
const summaryRow: React.CSSProperties = { minHeight: "var(--tap-min)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 };

/** What the photo had to do with the products under it, or without one, how to add it. */
function PhotoStrip({ scan }: { scan: ScanReads }) {
  const point = todaysPoint(scan);
  const seen = SPOTS.filter((spot) => scanSignalConcerns(scan).includes(SPOT[spot].concern));
  const colour = texBg(SPOT[point ?? "redness"].texture);
  return (
    <section data-testid="photo-strip" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 14, paddingInlineEnd: 16, borderRadius: 16, overflow: "hidden", background: colour, "--block": colour } as React.CSSProperties}>
      <div style={{ height: 112, flexShrink: 0, alignSelf: "flex-end", marginTop: 8, marginInlineStart: -4 }}><DrawnFace lit={point ? seen : undefined} /></div>
      <div style={{ minWidth: 0, padding: "12px 0" }}>
        {point ? (
          <>
            <p style={stripLine}>{t("사진에서 본 곳")}</p>
            <p style={{ ...stripLine, fontSize: 17, fontWeight: 700 }}>{seen.map((spot) => <span key={spot} style={{ display: "block" }}>{t(SPOT[spot].place)} · {t(SPOT[spot].label)}</span>)}</p>
          </>
        ) : (
          <>
            <p style={{ ...stripLine, fontWeight: 700 }}>{t("얼굴을 찍으면 이마와 볼까지 보고 골라요")}</p>
            <Link href="/scan" className="link">{t("얼굴 찍고 다시 고르기")}</Link>
          </>
        )}
      </div>
    </section>
  );
}
const stripLine: React.CSSProperties = { margin: 0, fontSize: 15, lineHeight: 1.4, color: "var(--ink)" };

function RoutineHalf({ label, steps, half }: { label: string; steps: RoutineStep[]; half: "am" | "pm" }) {
  return (
    <section style={{ marginTop: 30 }}>
      <h2 className="d3" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {half === "am" ? <SunIcon size={22} /> : <MoonIcon size={22} />}
        {label}
      </h2>
      <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
        {steps.map((step, index) => (
          <li key={step.id} style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: 10, padding: "18px 0", borderBottom: "1px solid var(--line)" }}>
            <span className="tnum" aria-hidden style={{ fontSize: 17, fontWeight: 700, color: "var(--ink)", lineHeight: 1.45 }}>{index + 1}</span>
            <div>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, lineHeight: 1.45, color: "var(--ink)" }}>
                {t(step.title)}{" "}
                {step.cadence && <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{t(step.cadence)}</span>}
              </h3>
              <p style={{ margin: "5px 0 0", fontSize: 15, lineHeight: 1.55, color: "var(--ink-soft)" }}>{t(step.body)}</p>
              <p className="small" style={{ marginTop: 5 }}>{t(step.why)}</p>
              {step.heroSku && (
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={step.heroSku.image} alt="" width={52} height={52} loading="lazy" style={{ width: 52, height: 52, borderRadius: 8, objectFit: "cover", flexShrink: 0 }} />
                  <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.45, color: "var(--ink)" }}>
                    <b>{t(step.heroSku.brand)} {t(step.heroSku.name)}</b>
                    {step.heroNote && <span style={{ display: "block", color: "var(--text-muted)" }}>{t(step.heroNote)}</span>}
                  </p>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CameraReading({ reads, scanApplied }: { reads: SkinReads; scanApplied: boolean }) {
  const trust = buildReportTrust(reads, scanApplied);
  const rows: { label: string; value: string; note: string }[] = [
    { label: t("유분"), value: reads.oil.value, note: explain("oil", reads.oil.value) },
    { label: t("모공/결"), value: reads.pores.value, note: explain("pores", reads.pores.value) },
    { label: t("붉은기"), value: reads.redness.value, note: explain("redness", reads.redness.value) },
    { label: t("전반"), value: reads.overall.value, note: "" },
    ...(reads.extras ?? []).map((extra) => ({ label: t(extra.label), value: extra.value, note: extra.note })),
  ];
  return (
    <section data-testid="camera-reading" style={section}>
      <h2 className="d3">{t("카메라로 본 피부")}</h2>
      <p className="body" style={{ marginTop: 8 }}>{t(trust.body)}</p>
      {reads.narrative && <p className="body" style={{ marginTop: 8 }}>{localizedNarrative(reads)}</p>}
      <dl style={{ margin: "14px 0 0" }}>
        {rows.map((row) => (
          <div key={row.label} style={{ display: "grid", gridTemplateColumns: "1fr auto", columnGap: 14, padding: "13px 0", borderBottom: "1px solid var(--line)" }}>
            <dt style={{ fontSize: 15.5, color: "var(--ink)" }}>{row.label}</dt>
            <dd style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: "var(--ink)", textAlign: "end" }}>{t(row.value)}</dd>
            {row.note && <dd className="small" style={{ gridColumn: "1 / -1", marginTop: 3 }}>{t(row.note)}</dd>}
          </div>
        ))}
      </dl>
      <details style={{ marginTop: 6 }}>
        <summary style={summaryRow}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{t("측정 환경")}</span>
          <span className="aru-details-marker" aria-hidden />
        </summary>
        <p style={{ margin: "4px 0 6px", fontSize: 15, fontWeight: 600 }}>{t(trust.title)}</p>
        <p className="small">
          {[t(trust.sourceLabel), ...trust.checks.slice(0, 3).map((check) => t(check))].join(" · ")}
        </p>
      </details>
      {trust.reasons.map((reason) => (
        <p key={reason} style={{ margin: "6px 0 0", fontSize: 14, color: "var(--alert)" }}>{t(reason)}</p>
      ))}
      {scanApplied ? (
        <>
          <p className="small" style={{ marginTop: 12 }}>{t("참고용 분석이며 조명과 각도에 따라 달라질 수 있어요.")}</p>
          <p className="small">{t("사진에서 보이는 특징을 보고 고른 화장품 추천이에요. 의료 진단이 아니에요.")}</p>
        </>
      ) : (
        <p className="small" style={{ marginTop: 12 }}>{t("조명, 각도, 메이크업에 따라 달라질 수 있는 참고용 분석이에요. 피부 질환을 진단하지 않아요.")}</p>
      )}
    </section>
  );
}
