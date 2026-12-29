"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { t } from "@/lib/i18n/core";
import { recordConsentEvent } from "@/lib/consent";
import type { SkinReads } from "@/lib/skin";
import type { SampleMeta } from "@/lib/labels";
import type { Comparison } from "@/lib/scan-memory";
import { getCurrentPilotSession, ofPartner } from "@/lib/pilot";
import type { Taken } from "@/lib/leave-out";
import { getScanHistory } from "@/lib/scan-history";
import { loadScanModel } from "@/lib/scan-model";
import { recordFunnelEvent } from "@/lib/funnel";
import { shouldShowFeedback } from "@/lib/ml-collection";
import { useFunnelPageView } from "@/app/use-funnel-page-view";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionGet } from "@/lib/session-store";
import { latestResult } from "@/lib/resume-last-result";
import { inAppBrowser } from "@/lib/in-app";
import { isSurvey, type Survey } from "@/lib/recommend";
import { SPOT, SPOTS, todaysPoint } from "@/lib/face-map";
import { ArrowIcon, SunIcon } from "@/app/components/brand";
import { Dab, DrawnFace } from "@/app/components/drawn-face";
import type { LandmarkerWorker } from "./landmarker-client";
import { useLandmarker } from "./use-landmarker";
import { useQualityLoop } from "./use-quality-loop";
import { useCaptureAnalysis } from "./use-capture-analysis";
import { openCamera, stopMediaStream, watchCameraStream, type CameraInterruptionReason } from "./camera-stream";
import {
  scanCaptureButtonLabel,
  scanCaptureReady,
  type CameraAttempt,
} from "./camera-quality";
import {
  CAPTURE_PROFILES,
  type CaptureMode,
} from "./types";
import { CameraGuide, GuideOval, QualityPanel, ScanModePicker } from "./guide";
import type { FaceShot } from "./face-shot";
import { ResultCard } from "./result-card";
import { TodaysPoint } from "./todays-point";
import { UsualCheck } from "./usual-check";
import { SomeoneElse } from "./someone-else";
import { Feedback } from "./feedback";
import { ScanSweep, Scanning } from "./scanning";
import { ScanControls } from "./scan-controls";
import { DeviceIcon } from "./icons";
import { InfoSheet } from "./info-sheet";
import { QuestionsInstead, WithoutCamera } from "./without-camera";
import { cameraFrame, debugStyle, frameNote, frameNoteText, liveColumn, videoStyle } from "./scan-styles";

type Phase = "init" | "ready" | "analyzing" | "result" | "noface" | "denied" | "unsupported" | "interrupted";

const CONSENT_STORAGE_ERROR = "동의 기록을 저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.";

/** The answers /report will show this photo with, by its own rule (`resumeLastResult`): the
 *  later of this tab's and the saved ones, which may name an ingredient to avoid that the
 *  older ones do not. Without any, or with a broken survey in this tab, it opens /survey. */
function answersNow(): Survey | null {
  const raw = sessionGet(DEVICE_DATA_KEY.survey);
  try {
    if (raw !== null && !isSurvey(JSON.parse(raw))) return null;
  } catch {
    return null;
  }
  return latestResult()?.survey ?? null;
}

/** Whether this person read an earlier result today, on this page or before a reload. The
 *  history holds every reading, the one on screen included, and /pilot empties it when the
 *  participant changes. */
function readOneToday(): boolean {
  return getScanHistory().filter((entry) => Date.now() - entry.ts < 12 * 60 * 60 * 1000).length > 1;
}

export default function Scan() {
  // scan_started fires at the shutter, so everything /scan lost before that —
  // above all a refused camera permission — left no trace. scan_opened is the
  // denominator that makes that loss countable; camera_blocked below names it.
  useFunnelPageView("scan_opened");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const phaseRef = useRef<Phase>("init");
  const startingRef = useRef(false);
  const disposedRef = useRef(false);
  const captureRef = useRef<(() => Promise<void>) | null>(null);
  const workerRef = useRef<LandmarkerWorker | null>(null);
  const useWorkerRef = useRef(false);
  const cameraAttemptRef = useRef<CameraAttempt>("high");
  const cropSizeRef = useRef<{ ai?: string; learning?: string; model?: string }>({});

  const [phase, setPhase] = useState<Phase>("init");
  // Every setPhase("denied") must set this too. The render below falls through to the
  // permission copy for anything it does not recognise, so a path that forgets tells
  // the user to grant a permission they have already granted — pinned by
  // tests/camera-denied-reason.test.ts.
  const [deniedReason, setDeniedReason] = useState<"permission" | "busy" | "notfound" | "attach">("permission");
  // Why the live camera stopped. "backgrounded" is ARU stopping its own stream when
  // the tab is hidden; "muted"/"ended" is the track dying under it, which on a phone
  // is almost always another app taking the camera. The user can act on the second
  // and not on the first, so the screen must not tell them the same thing.
  const [interruptReason, setInterruptReason] = useState<CameraInterruptionReason | "backgrounded">("backgrounded");
  const [reads, setReads] = useState<SkinReads | null>(null);
  const [usual, setUsual] = useState<Comparison | null>(null);
  const [taken, setTaken] = useState<Taken | null>(null);
  // This photo is of somebody else, so what is said about "you" leaves it out.
  const [leftOut, setLeftOut] = useState(false);
  // Staff mode: a reading has been on screen, so later answers are not blind (askFirst below).
  const [seenReading, setSeenReading] = useState(false);
  const [err, setErr] = useState("");
  const [survey, setSurvey] = useState<Survey | null>(null);
  const [face, setFace] = useState<FaceShot | null>(null);
  const [consent, setConsent] = useState(false);
  const [datasetConsent, setDatasetConsent] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode>("balanced");
  const [cropDataUrl, setCropDataUrl] = useState<string | null>(null);
  const [captureMeta, setCaptureMeta] = useState<SampleMeta | null>(null);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  useEffect(() => {
    phaseRef.current = phase;
    // The button that opens the camera can be a screen below the picture, and the options are
    // below the shutter, where auto capture can fire while they are on screen.
    if (phase === "ready" || phase === "analyzing") window.scrollTo({ top: 0 });
    if (phase !== "analyzing") return;
    // Read while the photo is analysed, so the result opens with its buttons settled.
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setSurvey(answersNow());
  }, [phase]);
  const {
    delegate: landmarkerDelegate,
    guideState,
    attempt: guideAttempt,
    ensureLandmarker,
    loadLandmarker,
    reloadLandmarker,
    failGuide,
    forceCpuDelegate,
  } = useLandmarker();
  const captureProfile = CAPTURE_PROFILES[captureMode];
  const [staffMode, setStaffMode] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const debugRef = useRef(false);
  useEffect(() => {
    // URL is client-only context here; reading it during render breaks hydration.
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect */
    setStaffMode(params.get("staff") === "1");
    const dbg = params.get("debug") === "1";
    setDebugMode(dbg);
    debugRef.current = dbg;
    /* eslint-enable react-hooks/set-state-in-effect */
    // Opt-in Web Worker inference offload (default off). Ships dark for on-device
    // validation; the main thread stays the default and the per-frame fallback.
    useWorkerRef.current = params.get("worker") === "1";
  }, []);

  const {
    quality,
    autoCapture,
    countdown,
    zones,
    debugInfo,
    lastCenterRef,
    readFrame,
    commitQuality,
    resetQualityLoop,
    resetAutoCaptureProgress,
    holdAutoCapture,
    toggleAutoCapture,
    stopQualityLoop,
  } = useQualityLoop({
    active: phase === "ready",
    captureMode,
    videoRef,
    streamRef,
    captureRef,
    workerRef,
    useWorkerRef,
    cameraAttemptRef,
    cropSizeRef,
    debugRef,
    guideAttempt,
    landmarkerDelegate,
    loadLandmarker,
    reloadLandmarker,
    failGuide,
    forceCpuDelegate,
  });

  const zonesReady = Boolean(zones);
  const canCapture = phase === "ready" && scanCaptureReady(quality, zonesReady);

  const startCamera = useCallback(async () => {
    // One start at a time. A second tap on 카메라로 살펴보기 / 다시 시도 / 카메라 다시 켜기
    // while getUserMedia was pending opened a second stream: when both opened, the later
    // one replaced the first after the page was already "ready", so the watcher (keyed on
    // phase) never watched it; when the later one failed because ARU's own first stream
    // held the camera, the page showed the busy screen over a live camera. The later tap
    // is ignored rather than allowed to win, because its getUserMedia is the call that can
    // fail on ARU's own camera.
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      setErr("");
      setReads(null);
      setFace(null);
      setCropDataUrl(null);
      setCaptureMeta(null);
      resetQualityLoop();
      if (!navigator.mediaDevices?.getUserMedia) {
        recordFunnelEvent("camera_blocked", { reason: "unsupported" });
        setPhase("unsupported");
        return;
      }

      // The face model and its runtime are 7.1 MB on a first visit, and nothing asked for them
      // until the camera was open. They start while the browser is still asking. A refusal it
      // already holds, or no camera, comes back before the timer and downloads nothing.
      const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
      const early = connection?.saveData || useWorkerRef.current ? undefined : setTimeout(() => void ensureLandmarker().catch(() => undefined), 150);

      let opened: Awaited<ReturnType<typeof openCamera>>;
      try {
        opened = await openCamera((constraints) => navigator.mediaDevices.getUserMedia(constraints));
      } catch (lastError) {
        const name = (lastError as { name?: string } | null)?.name;
        // AbortError is a granted camera that failed to start (Chrome "Timeout starting
        // video source", Firefox "Starting videoinput failed"), typically another app
        // holding it — the busy copy, not a permission the user has already given.
        const reason = name === "NotReadableError" || name === "AbortError" ? "busy" : name === "NotFoundError" || name === "OverconstrainedError" ? "notfound" : "permission";
        recordFunnelEvent("camera_blocked", { reason });
        setDeniedReason(reason);
        setPhase("denied");
        return;
      } finally {
        clearTimeout(early);
      }
      // The comparison with earlier photos is left out when its numbers are not there in time.
      void loadScanModel();
      const { stream, attempt } = opened;
      cameraAttemptRef.current = attempt;

      try {
        if (disposedRef.current) {
          stopMediaStream(stream);
          return;
        }
        stopMediaStream(streamRef.current);
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          // A play() rejection (iOS Low Power Mode / AbortError) does NOT mean the
          // camera was denied — the stream is live and attached. onLoadedMetadata
          // retries play; never route a play() reject to the denied dead-end.
          try {
            await videoRef.current.play();
          } catch {
            /* live stream attached; onLoadedMetadata will start playback */
          }
        }
        setPhase("ready");
      } catch {
        // The stream opened and then failed to attach. A different failure from a
        // refusal, and the user sees the same dead-end, so it is recorded separately —
        // and told separately: permission was granted here (getUserMedia resolved above),
        // so the 권한 copy would send the user to check a setting that is already correct.
        recordFunnelEvent("camera_blocked", { reason: "attach" });
        setDeniedReason("attach");
        setPhase("denied");
      }
    } finally {
      startingRef.current = false;
    }
  }, [ensureLandmarker, resetQualityLoop]);

  const stopCamera = useCallback(() => {
    if (videoRef.current) videoRef.current.srcObject = null;
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    stopQualityLoop();
  }, [stopQualityLoop]);

  const { capture, cancelCapture } = useCaptureAnalysis({
    videoRef,
    captureRef,
    cropSizeRef,
    lastCenterRef,
    captureMode,
    quality,
    guideState,
    consent,
    datasetConsent,
    ensureLandmarker,
    readFrame,
    commitQuality,
    resetAutoCaptureProgress,
    holdAutoCapture,
    stopCamera,
    setPhase,
    setAnalysisStep,
    setErr,
    setCropDataUrl,
    setCaptureMeta,
    setReads,
    setUsual,
    setTaken,
    setFace,
  });

  // "noface" holds the stream too: its 다시 시도 returns to "ready" on the same stream, and
  // the <video> is hidden meanwhile. Left out, a tab hidden on that screen kept the camera
  // capturing in the background, and a track that died there was never noticed.
  const interruptCamera = useCallback((reason: CameraInterruptionReason | "backgrounded") => {
    if (phaseRef.current !== "ready" && phaseRef.current !== "analyzing" && phaseRef.current !== "noface") return;
    // Claimed now, not after the render: an unload fires pagehide and then
    // visibilitychange in the same task, before React re-renders, so the guard above
    // let both through and one unload recorded camera_interrupted twice.
    phaseRef.current = "interrupted";
    cancelCapture();
    stopCamera();
    setErr("");
    setInterruptReason(reason);
    // A live camera dying was the one camera dead-end the funnel recorded nothing for.
    // The reason is carried from the call site rather than derived here, because the
    // backgrounding callers reach the same function and are not a loss.
    recordFunnelEvent("camera_interrupted", { reason });
    setPhase("interrupted");
  }, [cancelCapture, stopCamera]);

  function retryGuide() {
    reloadLandmarker();
  }

  useEffect(() => {
    const stream = streamRef.current;
    if (!stream || (phase !== "ready" && phase !== "analyzing" && phase !== "noface")) return;
    return watchCameraStream(stream, interruptCamera);
  }, [interruptCamera, phase]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) interruptCamera("backgrounded");
    };
    const handlePageHide = () => interruptCamera("backgrounded");
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [interruptCamera]);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      stopCamera();
      workerRef.current?.close();
      workerRef.current = null;
    };
  }, [stopCamera]);

  // The <video> is unmounted during the result phase, so 다시 찍기's
  // startCamera can resolve before the element exists — reattach on remount.
  useEffect(() => {
    const video = videoRef.current;
    if (phase !== "ready" || !video || !streamRef.current) return;
    if (video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
      void video.play();
    }
  }, [phase]);

  function reset() {
    setReads(null);
    setLeftOut(false);
    void startCamera();
  }

  function toggleAiConsent(next: boolean) {
    const session = getCurrentPilotSession();
    const event = recordConsentEvent("ai_analysis", next, session ? { participantId: session.participantId, sessionId: session.sessionId } : undefined);
    if (!event && next) {
      setErr(t(CONSENT_STORAGE_ERROR));
      return;
    }
    setConsent(next);
    setErr(event ? "" : t(CONSENT_STORAGE_ERROR));
  }

  function toggleDatasetConsent(next: boolean) {
    const session = getCurrentPilotSession();
    const event = recordConsentEvent("learning_crop", next, session ? { participantId: session.participantId, sessionId: session.sessionId } : undefined);
    if (!event && next) {
      setErr(t(CONSENT_STORAGE_ERROR));
      return;
    }
    setDatasetConsent(next);
    setErr(event ? "" : t(CONSENT_STORAGE_ERROR));
  }

  // Staff label the photo before the reading is on screen or read out (app/scan/feedback.tsx).
  // Only the first one: whoever has seen a reading of this face is no longer answering
  // blind, so the next photo gets the ordinary question under its result.
  const askFirst = staffMode && reads !== null && !seenReading && !leftOut && !readOneToday();
  // A partner's participant has no way on to the questions, products or shops. Our own pilot's
  // may look at theirs (docs/pilot-participant-kit.md).
  const partnerStudy = staffMode && ofPartner(getCurrentPilotSession()?.participantId);
  const questionsLink = !partnerStudy && <Link href="/survey" className="link" style={wayOut}>{t("카메라 없이 질문 5개로 시작하기")}</Link>;
  const openElsewhere = partnerStudy ? t("Safari나 Chrome에서 열면 촬영할 수 있어요.") : t("Safari나 Chrome에서 열면 촬영할 수 있어요. 사진 없이 질문에만 답해도 결과를 볼 수 있어요.");

  // How the scan went, for a screen reader. Each screen below replaces the one before
  // it, and a live region that mounts with its own screen is not announced, so the
  // region stays mounted through every phase and only its text changes. The strings
  // are the ones those screens already show (Scanning, ResultCard's headline, the
  // noface / denied / interrupted / unsupported copy) — pinned by
  // tests/scan-outcome-announcement.test.ts.
  let announcement = "";
  if (phase === "analyzing") announcement = t("피부 신호를 읽는 중");
  else if (phase === "result" && askFirst) announcement = t("결과를 보기 전에, 지금 내 피부는 어떤가요?");
  else if (phase === "result" && reads) announcement = t(reads.headline);
  else if (phase === "noface") announcement = t("피부가 선명하게 보이지 않았어요. 가이드라인에 맞춰서 밝은 곳에서 정면으로 다시 촬영해 주세요.");
  else if (phase === "denied")
    announcement =
      deniedReason === "busy"
        ? t("카메라를 다른 앱이 사용 중이에요. 다른 앱을 닫고 다시 시도해 주세요.")
        : deniedReason === "notfound"
          ? t("연결된 카메라를 찾지 못했어요.")
          : deniedReason === "attach"
            ? t("카메라는 켜졌는데 화면에 연결하지 못했어요. 다시 시도해 주세요.")
            : t("카메라 권한이 필요해요.");
  else if (phase === "interrupted")
    announcement = `${t("카메라가 잠시 멈췄어요.")} ${
      interruptReason === "backgrounded"
        ? t("계속하려면 카메라를 다시 켜주세요.")
        : t("다른 앱이 카메라를 쓰고 있을 수 있어요. 그 앱을 닫고 다시 켜주세요.")
    }`;
  else if (phase === "unsupported") announcement = t("이 브라우저에서는 카메라를 사용할 수 없어요.");

  // Never in staff mode: a study takes its photos without a product or a shop in between.
  const point = reads ? todaysPoint({ oil: reads.oil.level, redness: reads.redness.level, pores: reads.pores.level, confidence: reads.confidence, retakeRecommended: reads.retakeRecommended }) : null;

  const controls = (
    <ScanControls
      aiConsent={consent}
      datasetConsent={datasetConsent}
      autoCapture={autoCapture}
      onAiConsentChange={toggleAiConsent}
      onDatasetConsentChange={toggleDatasetConsent}
      onAutoCaptureChange={toggleAutoCapture}
      onInfoOpen={() => setInfoOpen(true)}
    />
  );

  return (
    <main className="page page-top" style={{ minHeight: "min(calc(100svh - var(--header-h)), 760px)", display: "flex", flexDirection: "column", paddingBottom: 24 }}>
      <p role="status" aria-live="polite" className="sr-only">{announcement}</p>

      {phase === "init" && (
        <>
          <h1 className="d2">{t("오늘의 피부를 카메라로 살펴볼게요")}</h1>
          <p className="body" style={{ marginTop: 10 }}>{t("얼굴을 가이드에 맞추면 밝기와 얼굴 위치를 확인한 뒤 자동으로 촬영해요.")}</p>
          <div style={readsHere}>
            {/* Smaller on a narrow phone, where the longest name needs the width. */}
            <div style={{ height: "clamp(100px, 108vw - 245px, 176px)", flexShrink: 0, alignSelf: "flex-end" }}><DrawnFace /></div>
            <ul style={{ listStyle: "none", margin: 0, padding: "0 0 14px", display: "grid", gap: 12 }}>
              {SPOTS.map((spot) => (
                <li key={spot} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 15.5, lineHeight: 1.35, color: "var(--ink)" }}>
                  <Dab spot={spot} size={24} />
                  <span><span style={{ display: "block", fontSize: 13 }}>{t(SPOT[spot].place)}</span><b>{t(SPOT[spot].label)}</b></span>
                </li>
              ))}
            </ul>
          </div>
          <ul style={{ listStyle: "none", margin: "22px 0 0", padding: "0 0 28px", display: "grid", gap: 16 }}>
            <li style={factRow}>
              <SunIcon />
              <span>{t("앞머리를 넘기고 창을 마주 보며, 화장과 안경 없이 찍어 주세요. 옆에서 드는 빛, 화장, 안경은 결과를 바꿀 수 있어요.")}</span>
            </li>
            <li style={factRow}>
              <DeviceIcon />
              <span>{t("사진은 이 기기에서 확인해요. 동의 없이 보내거나 저장하지 않아요.")}</span>
            </li>
          </ul>
          {/* A participant is asked before the camera opens. Once it does, the photo takes itself
              within seconds, with these below the screen, and a photo taken before the consent
              leaves nothing to compare. */}
          {staffMode && (
            <div style={{ paddingBottom: 28 }}>
              <p className="tnum" style={{ fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>{getCurrentPilotSession()?.participantId}</p>
              {controls}
              {err && <p role="alert" style={{ margin: "10px 0 0", fontSize: 14.5, lineHeight: 1.5, color: "var(--alert)" }}>{err}</p>}
            </div>
          )}
          <button type="button" data-testid="scan-start" className="btn btn-ink" style={{ marginTop: "auto" }} onClick={startCamera}>{t("카메라로 살펴보기")}</button>
          <p className="small" style={{ marginTop: 10, textAlign: "center" }}>{t("누르면 브라우저가 카메라를 써도 되는지 물어봐요.")}</p>
          {questionsLink}
        </>
      )}

      {(phase === "ready" || phase === "analyzing") && <h1 className="sr-only">{t("오늘의 피부를 카메라로 살펴볼게요")}</h1>}

      {phase !== "result" && (
        <div style={cameraFrame(phase === "ready" || phase === "analyzing")}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={() => videoRef.current?.play().catch(() => {})}
            style={videoStyle}
          />
          {phase === "ready" && guideState === "ready" && <CameraGuide quality={quality} zones={zones} />}
          {phase === "ready" && guideState === "loading" && (
            <>
              <GuideOval />
              <div style={frameNote}>
                <p style={frameNoteText}>{t("얼굴 가이드 불러오는 중…")}</p>
              </div>
            </>
          )}
          {phase === "ready" && guideState === "failed" && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", justifyContent: "center", padding: 24, background: "var(--surface-tint)" }}>
              <p className="d3">{t("얼굴 가이드를 불러오지 못했어요.")}</p>
              <p className="body" style={{ marginTop: 6 }}>{t("네트워크를 확인하고 다시 시도해 주세요.")}</p>
              <button type="button" className="btn btn-ink btn-sm" style={{ marginTop: 18 }} onClick={retryGuide}>{t("다시 시도")}</button>
              {questionsLink}
            </div>
          )}
          {phase === "analyzing" && <ScanSweep />}
          {debugMode && debugInfo && (
            <div style={{ position: "absolute", top: 6, left: 6, right: 6, background: "rgb(20 23 26 / 0.8)", color: "#fff", fontSize: 10.5, fontFamily: "var(--font-mono)", lineHeight: 1.5, padding: "6px 8px", borderRadius: 6, pointerEvents: "none", zIndex: 20 }}>
              {Object.entries(debugInfo).map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 8, color: typeof v === "boolean" ? (v ? "#7de89a" : "#ff8c7d") : "#fff" }}>
                  <span style={{ opacity: 0.8 }}>{k}</span>
                  <span>{String(v)}</span>
                </div>
              ))}
            </div>
          )}
          {phase === "ready" && countdown !== null && (
            <div role="status" aria-live="polite" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
              <span className="tnum" style={{ display: "grid", placeItems: "center", width: 112, height: 112, borderRadius: 56, background: "rgb(20 23 26 / 0.74)", color: "var(--paper)", fontSize: 60, fontWeight: 700, lineHeight: 1 }}>{countdown}</span>
              <div style={frameNote}>
                <p style={frameNoteText}>{quality.message}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {phase === "ready" && (
        <div style={liveColumn}>
          <p role="status" aria-live="polite" style={{ display: "flex", alignItems: "center", gap: 8, margin: "12px 0 0", fontSize: 15, lineHeight: 1.4, fontWeight: 600, color: "var(--ink)" }}>
            <span aria-hidden style={{ width: 9, height: 9, borderRadius: 5, background: quality.face ? "var(--success)" : "var(--muted)", flexShrink: 0 }} />
            <span>{quality.face ? t("얼굴 인식됨 · 피부 신호를 읽고 있어요") : t("얼굴을 화면 안에 맞춰주세요")}</span>
          </p>
          <QualityPanel quality={quality} requireSteady={captureProfile.requiresSteady} zonesReady={zonesReady} />
        </div>
      )}
      {phase === "analyzing" && (
        <div style={liveColumn}>
          <Scanning step={analysisStep} />
        </div>
      )}

      {(phase === "ready" || phase === "analyzing") && (
        <div style={{ ...liveColumn, position: phase === "ready" ? "sticky" : "static", bottom: 0, zIndex: 5, background: "var(--paper)", padding: "12px 0 calc(10px + env(safe-area-inset-bottom))" }}>
          {err && <p role="alert" style={{ margin: "0 0 10px", fontSize: 14.5, lineHeight: 1.5, color: "var(--alert)" }}>{err}</p>}
          <button type="button" data-testid="scan-capture" className="btn btn-ink" onClick={capture} disabled={phase === "analyzing" || !canCapture || guideState !== "ready"}>
            {t(scanCaptureButtonLabel({ phase, countdown, guideReady: guideState === "ready", canCapture, zonesReady }))}
          </button>
          {guideState !== "failed" && !staffMode && <QuestionsInstead blocked={phase === "ready" && (!canCapture || err !== "")} />}
        </div>
      )}

      {phase === "ready" && (
        <div style={liveColumn}>
          {staffMode && <ScanModePicker mode={captureMode} onChange={setCaptureMode} />}
          {controls}
        </div>
      )}

      {phase === "denied" && (
        <>
          <h1 className="d2">{t("카메라 화면을 열지 못했어요")}</h1>
          <p className="body" style={{ marginTop: 10 }}>
            {deniedReason === "busy"
              ? t("카메라를 다른 앱이 사용 중이에요. 다른 앱을 닫고 다시 시도해 주세요.")
              : deniedReason === "notfound"
                ? t("연결된 카메라를 찾지 못했어요.")
                : deniedReason === "attach"
                  ? t("카메라는 켜졌는데 화면에 연결하지 못했어요. 다시 시도해 주세요.")
                  : t("카메라 권한이 필요해요.")}
            {deniedReason === "permission" && (
              <span style={{ display: "block", marginTop: 4 }}>
                {inAppBrowser()
                  ? openElsewhere
                  : t("주소창이나 기기 설정에서 이 사이트의 카메라를 허용한 뒤 다시 시도해 주세요.")}
              </span>
            )}
          </p>
          {deniedReason === "permission" && inAppBrowser() && !staffMode ? (
            <WithoutCamera onRetry={() => void startCamera()} />
          ) : (
            <>
              <button type="button" className="btn btn-ink" style={recover} onClick={() => void startCamera()}>{t("다시 시도")}</button>
              {questionsLink}
            </>
          )}
        </>
      )}
      {phase === "interrupted" && (
        <>
          <h1 className="d2">{t("카메라가 잠시 멈췄어요.")}</h1>
          <p className="body" style={{ marginTop: 10 }}>
            {interruptReason === "backgrounded"
              ? t("계속하려면 카메라를 다시 켜주세요.")
              : t("다른 앱이 카메라를 쓰고 있을 수 있어요. 그 앱을 닫고 다시 켜주세요.")}
          </p>
          <button type="button" className="btn btn-ink" style={recover} onClick={() => void startCamera()}>{t("카메라 다시 켜기")}</button>
          {questionsLink}
        </>
      )}
      {phase === "noface" && (
        <>
          <h1 className="d2">{t("한 번만 더 찍어 볼까요?")}</h1>
          <p className="body" style={{ marginTop: 10 }}>{t("피부가 선명하게 보이지 않았어요. 가이드라인에 맞춰서 밝은 곳에서 정면으로 다시 촬영해 주세요.")}</p>
          <button type="button" className="btn btn-ink" style={recover} onClick={() => setPhase("ready")}>{t("다시 시도")}</button>
          {questionsLink}
        </>
      )}
      {phase === "unsupported" && (
        <>
          <h1 className="d2">{t("이 브라우저에서는 카메라를 사용할 수 없어요.")}</h1>
          <p className="body" style={{ marginTop: 10 }}>{openElsewhere}</p>
          {staffMode ? questionsLink : <WithoutCamera />}
        </>
      )}

      {infoOpen && <InfoSheet staffMode={staffMode} onClose={() => setInfoOpen(false)} />}

      {/* 다시 찍기 clears the reading at once; the camera takes a moment to open. */}
      {phase === "result" && !reads && <h1 className="d2">{t("카메라를 켜는 중이에요")}</h1>}
      {phase === "result" && reads && (
        <>
          {!askFirst && (
            <>
              {/* A study's phone goes from one person to the next, so it shows nobody's face. */}
              <ResultCard reads={reads} used={leftOut || partnerStudy ? null : point !== null} face={staffMode ? null : face} point={leftOut ? null : point}>
              {point && !leftOut && !staffMode && <TodaysPoint point={point} reads={reads} survey={survey} />}
              {/* <Link>, not <a>: in a browser that refuses site storage the reading is held
                  only in lib/session-store.ts's in-memory Map, which a full page load empties
                  before the next screen can read it. A new reading already reset the report to
                  its first step (use-capture-analysis.ts). */}
              {!staffMode && <div className="stack" style={{ marginTop: 20, gap: 8 }}>
                {reads.retakeRecommended && <button type="button" className="btn btn-ink" onClick={reset}>{t("다시 찍기")}</button>}
                {survey ? (
                  <Link href="/report" className={reads.retakeRecommended ? "btn btn-line" : "btn btn-ink"}>
                    {!point || leftOut ? t("내 결과 보기") : t("이 사진까지 반영한 결과 보기")} <ArrowIcon size={20} />
                  </Link>
                ) : (
                  <Link href="/survey" className={reads.retakeRecommended ? "btn btn-line" : "btn btn-ink"}>
                    {t("질문 5개에 답하고 결과 보기")} <ArrowIcon size={20} />
                  </Link>
                )}
                {!reads.retakeRecommended && <button type="button" className="btn btn-line" onClick={reset}>{t("다시 찍기")}</button>}
              </div>}
              {taken && <SomeoneElse key={taken.ts.at(-1)} taken={taken} onChange={setLeftOut} />}
              </ResultCard>
              {usual && !leftOut && <UsualCheck key={taken?.ts.at(-1)} usual={usual} times={taken?.ts} />}
              <p className="small" style={{ marginTop: 16 }}>{t("조명, 각도, 메이크업에 따라 달라질 수 있는 참고용 분석이에요. 피부 질환을 진단하지 않아요.")}</p>
              {staffMode && getCurrentPilotSession() && (
                <details style={{ marginTop: 12, fontSize: 14, color: "var(--text-muted)" }}>
                  <summary style={{ minHeight: "var(--tap-min)", display: "flex", alignItems: "center" }}>{t("디버그 신호 보기")}</summary>
                  <pre style={debugStyle}>
{`shine = ${reads.raw.shine.toFixed(3)} -> ${reads.oil.value}
relRedness = ${reads.raw.relRedness.toFixed(4)} -> ${reads.redness.value}
texture = ${reads.raw.cov.toFixed(3)} -> ${reads.pores.value}
tzoneL / cheekL = ${reads.raw.tzoneL.toFixed(0)} / ${reads.raw.cheekL.toFixed(0)}`}
                  </pre>
                </details>
              )}
            </>
          )}
          {/* Hidden and not removed: an undo keeps an answer already given. */}
          {taken && shouldShowFeedback({ hasReads: Boolean(reads), staffMode, datasetConsent }) && (
            <div hidden={leftOut}>
              <Feedback ts={taken.ts.at(-1)!} reads={reads} cropDataUrl={cropDataUrl} captureMeta={captureMeta} blind={askFirst} onAnswered={() => setSeenReading(true)} />
            </div>
          )}
          {/* A study goes on to the next photo, and only after the question about this one: a
              photo without an answer is lost to it. */}
          {staffMode && !askFirst && (
            <div className="stack" style={{ marginTop: 28, gap: 8 }}>
              <button type="button" className="btn btn-ink" onClick={reset}>{t("다시 찍기")}</button>
              {!partnerStudy && (
                <Link href={survey ? "/report" : "/survey"} className="btn btn-line">
                  {survey ? t("내 결과 보기") : t("질문 5개에 답하고 결과 보기")} <ArrowIcon size={20} />
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}

/** The face and what is read on it, on the colour of the first reading. */
const readsHere = { display: "flex", alignItems: "center", justifyContent: "center", gap: 14, marginTop: 20, paddingTop: 14, paddingInline: "4px 14px", borderRadius: 16, overflow: "hidden", background: "var(--tex-cream)", "--block": "var(--tex-cream)" } as CSSProperties;
const factRow: CSSProperties = { display: "flex", gap: 14, fontSize: 16, lineHeight: 1.5, color: "var(--ink)", textWrap: "pretty" };
/** The way back to the camera, under the sentence that says what stopped it. */
const recover: CSSProperties = { marginTop: 28 };
const wayOut: CSSProperties = { justifyContent: "center", marginTop: 8 };
