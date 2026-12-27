"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowIcon, CheckIcon } from "@/app/components/brand";
import { recordFunnelEvent, recordPageView } from "@/lib/funnel";
import type { Avoid, Category, Concern } from "@/lib/skus";
import { listed, scanIsRecent, scanSignalConcerns, shouldApplyScan, type ScanReads, type Survey as SurveyT } from "@/lib/recommend";
import { t } from "@/lib/i18n/core";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionGet, sessionRemove, sessionSet } from "@/lib/session-store";
import { isScanReads, nextStamp } from "@/lib/last-result";
import { resumeLastResult } from "@/lib/resume-last-result";
import { friendType, friendTypeFromLink, rememberFriendType } from "@/lib/share-type";
import { storedOption, storedOptions } from "@/lib/stored-option";
import { BUDGETS, CATEGORIES, START_BUDGET, startCategory } from "@/lib/survey-start";
import { skinTypeFrom, textureType, type FeelAnswers } from "@/lib/texture-type";

const CONCERNS: Concern[] = ["모공", "블랙헤드", "붉은기", "건조", "수분부족", "유분", "트러블", "잡티", "칙칙함", "각질", "탄력", "민감"];
const AVOIDS: Avoid[] = ["향료", "알코올", "에센셜오일", "파라벤", "실리콘", "인공색소", "광물성오일"];
const BUDGET_WONS = BUDGETS.map((b) => b.won);

// The option order is the stored value (lib/texture-type.ts), so it does not move.
const FEEL_QUESTIONS = [
  { id: "bare", ask: "세안하고 30분, 아무것도 안 바르면?", options: ["얼굴 전체가 당겨요", "볼만 당겨요", "편안해요", "벌써 번들거려요"] },
  { id: "noon", ask: "오후 3시, 거울 속 T존은?", options: ["보송해요", "은은하게 윤이 나요", "번들거려요", "번들거리는데 속은 당겨요"] },
  { id: "react", ask: "처음 쓰는 제품을 바르면?", options: ["별일 없어요", "가끔 따끔해요", "자주 붉어져요"] },
] as const;
type FeelId = (typeof FEEL_QUESTIONS)[number]["id"];
type Feel = Record<FeelId, number | null>;

const STEPS = [...FEEL_QUESTIONS.map((q) => q.id), "concerns", "avoid"] as const;
const LAST = STEPS.length - 1;

const clock = () => Date.now();

type ScanHint = { concerns: Concern[]; text: string } | null;

/** The photo this test is taken with. The same guard /report reads the key through: a
 *  wrong-shaped value is not a reading. Nor is one that came back with a result saved days
 *  ago, which would steer today's answers and today's type. */
function currentScan(): ScanReads {
  try {
    const parsed: unknown = JSON.parse(sessionGet(DEVICE_DATA_KEY.scan) ?? "null");
    return isScanReads(parsed) && scanIsRecent(parsed, clock()) ? parsed : null;
  } catch {
    return null;
  }
}

// A friend's page is server-rendered, so its button works before the page's own script has
// run, and a tap that early left no trace of the friend. Only when this very page was opened
// from there: the address outlives a reload and every later page of the tab, and must not
// undo a deletion.
let friendLinkRead = false;
function readFriendLink(): void {
  if (friendLinkRead) return;
  friendLinkRead = true;
  const [arrival] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (arrival && (arrival.type !== "navigate" || new URL(arrival.name).pathname !== "/survey")) return;
  const key = friendTypeFromLink(document.referrer, window.location.origin);
  if (!key || friendType() === key) return;
  rememberFriendType(key);
  recordFunnelEvent("share_landed");
}

function loadScanHint(): ScanHint {
  if (typeof window === "undefined") return null;
  try {
    const scan = currentScan();
    if (!scan) return null;
    // `shouldApplyScan`, not a second copy of its condition: this sentence promises what
    // /report will do with the same reading.
    if (!shouldApplyScan(scan)) {
      return { concerns: [], text: t("사진이 충분히 선명하지 않아서 내 답변을 중심으로 정리할게요.") };
    }
    const concerns = scanSignalConcerns(scan);
    return concerns.length
      ? { concerns, text: t("사진에서 확인한 {signals} 항목을 먼저 선택했어요. 내 느낌과 다르면 바꿔주세요.", { signals: listed(concerns.map((c) => t(c))) }) }
      : { concerns: [], text: t("사진에서 뚜렷하게 보이는 항목이 적어서 내 답변을 중심으로 살펴볼게요.") };
  } catch {
    return null;
  }
}

function readObject(key: string): Record<string, unknown> | null {
  try {
    const raw = sessionGet(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** An answer index a question still offers, or null. */
function storedFeel(id: FeelId, value: unknown): number | null {
  const question = FEEL_QUESTIONS.find((q) => q.id === id);
  return Number.isInteger(value) && question && (value as number) >= 0 && (value as number) < question.options.length ? (value as number) : null;
}

export default function Survey() {
  const router = useRouter();
  const surveyViewRecorded = useRef(false);
  const submitting = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // When a step last changed, and whether a press asked for it.
  const movedAt = useRef(0);
  const focusHeading = useRef(false);
  const [step, setStep] = useState(0);
  // The furthest step shown, and what an earlier draft already held. Together they say
  // which answers are the visitor's own; see the effect that writes the draft.
  const [reached, setReached] = useState(0);
  const [fromDraft, setFromDraft] = useState<{ concerns: boolean; avoid: boolean; hintFor: string | null }>({ concerns: false, avoid: false, hintFor: null });
  const [feel, setFeel] = useState<Feel>({ bare: null, noon: null, react: null });
  const [concerns, setConcerns] = useState<Concern[]>([]);
  const [avoid, setAvoid] = useState<Avoid[]>([]);
  // Kept from an earlier visit so a retake does not reset what they were shopping for.
  const [shopping, setShopping] = useState<{ category: Category | null; budget: number | null }>({ category: null, budget: null });
  const [scanHint, setScanHint] = useState<ScanHint>(null);
  const [hintFor, setHintFor] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!surveyViewRecorded.current) {
      surveyViewRecorded.current = true;
      recordPageView("survey_viewed");
    }
    // Device storage is client-only; reading it in the first render would not hydrate.
    /* eslint-disable react-hooks/set-state-in-effect */
    readFriendLink();
    // A new tab starts from the saved result, so a retake keeps the avoid list, the budget
    // and the category that were set last time.
    resumeLastResult();
    // The submitted answers first, then the draft over them field by field: the draft is
    // what was on screen when a language switch threw the tree away (key={active} in
    // lib/i18n.tsx). A value no chip offers any more is not restored.
    const saved = readObject(DEVICE_DATA_KEY.survey);
    const draft = readObject(DEVICE_DATA_KEY.surveyDraft);
    const savedFeel = (saved?.feel && typeof saved.feel === "object" ? saved.feel : {}) as Record<string, unknown>;
    const pick = (id: FeelId) => storedFeel(id, draft?.[id]) ?? storedFeel(id, savedFeel[id]);
    setFeel({ bare: pick("bare"), noon: pick("noon"), react: pick("react") });
    const draftConcerns = storedOptions(CONCERNS, draft?.concerns);
    const draftAvoid = storedOptions(AVOIDS, draft?.avoid);
    const restoredConcerns = draftConcerns ?? storedOptions(CONCERNS, saved?.concerns) ?? [];
    setAvoid(draftAvoid ?? storedOptions(AVOIDS, saved?.avoid) ?? []);
    setShopping({ category: storedOption(CATEGORIES, saved?.category), budget: storedOption(BUDGET_WONS, saved?.budget) });
    const draftStep = draft?.step;
    if (Number.isInteger(draftStep) && (draftStep as number) >= 0 && (draftStep as number) <= LAST) {
      setStep(draftStep as number);
      setReached(draftStep as number);
    }

    // The hint ADDS its concerns to whatever is selected, once per distinct reading. The
    // sentence names them as selected, so each one has to be pressed; and `hintFor`
    // records which reading was absorbed, so a remount does not re-press one the visitor
    // has turned off since.
    const hint = loadScanHint();
    const signature = hint ? hint.concerns.join(",") : null;
    const absorbed = typeof draft?.hintFor === "string" ? draft.hintFor : null;
    setFromDraft({ concerns: draftConcerns !== null, avoid: draftAvoid !== null, hintFor: absorbed });
    const added = hint && absorbed !== signature ? hint.concerns.filter((concern) => !restoredConcerns.includes(concern)) : [];
    setConcerns([...restoredConcerns, ...added]);
    setScanHint(hint);
    setHintFor(hint ? signature : absorbed);
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!loaded || submitting.current) return;
    // A list goes in once its question has been on screen: an empty one means "none", and
    // written any earlier it would say so for a question nobody was asked, over the saved
    // answers a new tab brings back later. The hint is shown on the concerns question, so
    // it counts as absorbed from there too. JSON.stringify leaves an undefined field out.
    const seen = (id: (typeof STEPS)[number]) => reached >= STEPS.indexOf(id);
    sessionSet(
      DEVICE_DATA_KEY.surveyDraft,
      JSON.stringify({
        ...feel,
        concerns: seen("concerns") || fromDraft.concerns ? concerns : undefined,
        avoid: seen("avoid") || fromDraft.avoid ? avoid : undefined,
        hintFor: seen("concerns") ? hintFor : fromDraft.hintFor,
        step,
        at: clock(),
      }),
    );
  }, [loaded, feel, concerns, avoid, hintFor, step, reached, fromDraft]);

  useEffect(() => {
    // The result opens on the tap that finishes the test instead of half a second after it.
    if (step >= STEPS.indexOf("concerns")) router.prefetch("/report");
  }, [step, router]);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    headingRef.current?.focus();
  }, [step]);

  function goTo(next: number) {
    movedAt.current = clock();
    focusHeading.current = true;
    const to = Math.max(0, Math.min(LAST, next));
    setStep(to);
    setReached((furthest) => Math.max(furthest, to));
    window.scrollTo({ top: 0 });
  }

  // A double tap on an answer would land its second tap on the next question, which has a
  // row in the same place, and one on "previous" would go back twice. Presses in the first
  // moment of a step do nothing.
  const settling = () => clock() - movedAt.current < 350;

  function answer(id: FeelId, value: number) {
    if (settling()) return;
    setFeel((prev) => ({ ...prev, [id]: value }));
    goTo(step + 1);
  }

  function toggle<T>(list: T[], value: T, set: (next: T[]) => void) {
    if (settling()) return;
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  function submit() {
    // The route change is not instant, so a second press ran the whole body again.
    if (settling() || submitting.current) return;
    const missing = FEEL_QUESTIONS.findIndex((q) => feel[q.id] === null);
    if (missing >= 0) {
      goTo(missing);
      return;
    }
    submitting.current = true;
    setSaveErr("");
    const answers = feel as FeelAnswers;
    const type = skinTypeFrom(answers);
    const key = textureType({ type, concerns, feel: answers }).key;
    // A photo from another day stays out of this result.
    const scanned = currentScan() !== null;
    const absorbed = scanned ? hintFor : null;
    const survey: SurveyT & { feel: FeelAnswers } = {
      type,
      concerns,
      category: shopping.category ?? startCategory(key),
      budget: shopping.budget ?? START_BUDGET,
      avoid,
      feel: answers,
      at: nextStamp(),
      hintFor: absorbed ?? "",
    };
    try {
      if (!scanned) {
        sessionRemove(DEVICE_DATA_KEY.scan);
        sessionRemove(DEVICE_DATA_KEY.reads);
      }
      sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(survey));
      // A new set of answers opens the report on its first step.
      sessionRemove(DEVICE_DATA_KEY.reportStep);
      // The draft keeps only which scan reading was absorbed; every answer now lives in
      // the survey, so nothing stale can be restored over it.
      if (absorbed) sessionSet(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ hintFor: absorbed }));
      else sessionRemove(DEVICE_DATA_KEY.surveyDraft);
    } catch {
      setSaveErr(t("답변을 저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요."));
      submitting.current = false;
      return;
    }
    // Whether a scan reading exists, applied or not; /report's reco_viewed says whether it was used.
    recordFunnelEvent("survey_completed", { concerns: concerns.length, hasScan: scanHint !== null });
    // Replaced, so Back from the result does not reopen the test at question 1.
    router.replace("/report");
  }

  const id = STEPS[step];
  const question = FEEL_QUESTIONS.find((q) => q.id === id);
  const title = question ? t(question.ask) : id === "concerns" ? t("요즘 신경 쓰이는 건?") : t("피하고 싶은 성분이 있나요?");

  return (
    <main className="page page-top" style={{ minHeight: "calc(100svh - var(--header-h))", display: "flex", flexDirection: "column", paddingBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: "var(--tap-min)" }}>
        <div role="progressbar" aria-label={t("진행 단계")} aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} style={{ flex: 1, display: "flex", gap: 4 }}>
          {STEPS.map((s, i) => (
            <span key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= step ? "var(--ink)" : "var(--line)", transition: "background-color .25s ease" }} />
          ))}
        </div>
        <span className="small tnum" dir="ltr">{step + 1}/{STEPS.length}</span>
      </div>

      <div key={step} style={{ animation: "aru-enter .28s ease both", marginTop: 22 }}>
        <h1 ref={headingRef} tabIndex={-1} className="d2">{title}</h1>

        {question && (
          <div role="group" aria-label={title} className="stack" style={{ marginTop: 26, gap: 10 }}>
            {question.options.map((option, i) => (
              <button key={option} type="button" className="choice" aria-pressed={feel[question.id] === i} onClick={() => answer(question.id, i)}>
                <span>{t(option)}</span>
                {feel[question.id] === i && <CheckIcon size={20} />}
              </button>
            ))}
          </div>
        )}

        {id === "concerns" && (
          <>
            <p className="body" style={{ marginTop: 8 }}>{t("여러 개 골라도 돼요.")}</p>
            {scanHint && (
              <div style={{ background: "var(--surface-tint)", borderRadius: 10, padding: "13px 15px 5px", marginTop: 18 }}>
                <p style={{ fontSize: 14.5, lineHeight: 1.55, color: "var(--ink)" }}>{scanHint.text}</p>
                <Link href="/scan" className="link link-muted">{t("카메라로 다시 살펴보기")}</Link>
              </div>
            )}
            <Chips label={title} options={CONCERNS} selected={concerns} onPick={(v) => toggle(concerns, v, setConcerns)} />
          </>
        )}

        {id === "avoid" && (
          <>
            <p className="body" style={{ marginTop: 8 }}>{t("없으면 바로 결과를 봐도 돼요.")}</p>
            <Chips label={title} options={AVOIDS} selected={avoid} onPick={(v) => toggle(avoid, v, setAvoid)} />
          </>
        )}
      </div>

      <div style={{ marginTop: "auto", paddingTop: 32 }}>
        {id === "concerns" && (
          <button type="button" className="btn btn-ink" onClick={() => !settling() && goTo(step + 1)}>
            {concerns.length ? t("다음") : t("딱히 없어요")}
          </button>
        )}
        {id === "avoid" && (
          <button type="button" className="btn btn-ink" onClick={submit}>
            {t("내 제형 보기")} <ArrowIcon size={20} />
          </button>
        )}
        {saveErr && <p role="alert" style={{ fontSize: 14, color: "var(--alert)", textAlign: "center", marginTop: 10 }}>{saveErr}</p>}
        {step > 0 && (
          <button type="button" className="link link-muted" style={{ width: "100%", justifyContent: "center", textDecoration: "none", marginTop: 4 }} onClick={() => !settling() && goTo(step - 1)}>
            {t("이전 질문")}
          </button>
        )}
      </div>
    </main>
  );
}

function Chips<T extends string>({ label, options, selected, onPick }: { label: string; options: T[]; selected: T[]; onPick: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="chip-row" style={{ marginTop: 20 }}>
      {options.map((option) => (
        <button key={option} type="button" className="chip" aria-pressed={selected.includes(option)} onClick={() => onPick(option)}>
          {t(option)}
        </button>
      ))}
    </div>
  );
}
