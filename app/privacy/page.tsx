"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { clearConsentEvents, CONSENT_VERSION, exportConsentEvents, getConsentEvents } from "@/lib/consent";
import { clearCropSamples, cropSampleCount, exportCropSamples } from "@/lib/crops";
import { clearLabels, exportLabels, labelCount } from "@/lib/labels";
import { checkinCount, clearCareIntents, getCareIntents, productUseCount } from "@/lib/store";
import { clearCommerceClickEvents, commerceClickCounts } from "@/lib/funnel";
import { t, useLanguage } from "@/lib/i18n";
import { clearAllDeviceData, DEVICE_DATA_KEY, remainingDeviceDataKeys, type DeviceStorage } from "@/lib/device-data";
import { AdvanceNoticeText, USAGE_SWITCH_ID } from "@/app/components/advance-notice";
import { useMeasurement } from "@/app/use-measurement";
import { useOnReturn } from "@/app/use-on-return";
import { getScanHistory } from "@/lib/scan-history";
import { getScanMemory } from "@/lib/scan-memory";
import { holdSavedReading } from "@/lib/leave-out";
import { sessionRemove } from "@/lib/session-store";
import { measurementNotice } from "@/lib/measurement";
import { MEASUREMENT_FACTS } from "@/lib/measurement-facts";
import { clearHalfLog } from "@/lib/half-log";
import { getShelf, getSkinLog } from "@/lib/skin-log";
import { jumpTo } from "@/lib/page-nav";
import { UsageContact, UsageSection } from "./usage-section";

// Isolated (LRI…PDI), or an Arabic sentence reorders the date inside the version.
const SHOWN_VERSION = `\u2066${CONSENT_VERSION}\u2069`;

// Every product and consultation link record on this device, never one click twice: /care
// writes a care intent (and, for a purchase link, a commerce_clicked row too); /report's
// merchant links write only the commerce_clicked row. A /care row with no purchase
// intent left beside it still counts, so the count is 0 only when nothing is stored and
// the delete button can always reach a record. (If the funnel's ring has evicted an old
// /care row while a newer one lost its intent to a refused write, one of the two clicks
// goes uncounted.)
function linkRecordCount() {
  const intents = getCareIntents();
  const purchases = intents.filter((intent) => intent?.kind === "purchase").length;
  const clicks = commerceClickCounts();
  return intents.length + clicks.other + Math.max(0, clicks.care - purchases);
}

const shelfCount = () => getShelf().length + productUseCount();

// Getters, not values: where the browser refuses storage, reading `window.localStorage`
// itself throws, and it has to throw inside the per-key try blocks.
const DEVICE: DeviceStorage = {
  get local() {
    return window.localStorage;
  },
  get session() {
    return window.sessionStorage;
  },
};

/** A damaged record counts as none here, so that the page and its delete buttons still open.
 *  lib/consent.ts keeps its error: there, "none" would be a statement about consent. */
function consentCount(): number {
  try {
    const events: unknown = getConsentEvents();
    return Array.isArray(events) ? events.length : 0;
  } catch {
    return 0;
  }
}

export default function PrivacyPage() {
  useLanguage();
  const [labelTotal, setLabelTotal] = useState(0);
  const [cropTotal, setCropTotal] = useState(0);
  const [consentTotal, setConsentTotal] = useState(0);
  const [careTotal, setCareTotal] = useState(0);
  const [weekTotal, setWeekTotal] = useState(0);
  const [shelfTotal, setShelfTotal] = useState(0);
  const [checkinTotal, setCheckinTotal] = useState(0);
  const [comparedTotal, setComparedTotal] = useState(0);
  const [scannedTotal, setScannedTotal] = useState(0);
  const [deleteState, setDeleteState] = useState<"idle" | "confirm" | "done" | "error">("idle");
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);
  const doneStatusRef = useRef<HTMLParagraphElement>(null);
  const shownDeleteState = useRef(deleteState);
  const notice = measurementNotice();
  const { phase, off, held, read: readMeasurement } = useMeasurement();
  // The page says what is true when it is read: sending changes several sentences below, and
  // for a browser that switched it off some of them stay as they were.
  const on = phase === "on";
  const sending = on && !off;

  function readCounts() {
    setLabelTotal(labelCount());
    setCropTotal(cropSampleCount());
    setConsentTotal(consentCount());
    setCareTotal(linkRecordCount());
    setWeekTotal(getSkinLog().length);
    setShelfTotal(shelfCount());
    setCheckinTotal(checkinCount());
    setComparedTotal(getScanMemory().length);
    setScannedTotal(getScanHistory().length);
  }

  // localStorage counts are client-only; reading them during the first
  // render caused an SSR hydration mismatch (React #418) once data existed.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(readCounts, []);
  // Another tab may have saved something since: a count left at 0 kept its delete button
  // from working, and "everything is deleted" stayed up over new data.
  useOnReturn(() => {
    readCounts();
    if (deleteState !== "done" || remainingDeviceDataKeys(DEVICE).length === 0) return;
    // Focus is taken along only when it stands on the line that goes away.
    if (document.activeElement !== doneStatusRef.current) shownDeleteState.current = "idle";
    setDeleteState("idle");
  });

  useEffect(() => {
    // Each step of the delete flow unmounts the button that was just pressed, so
    // focus fell to <body> and a keyboard or screen-reader user was never told the
    // confirmation (or the outcome) had appeared. Move focus to what replaced it.
    // Compared with the last state handled rather than skipped on a first-run flag,
    // so page load (and Strict Mode's second effect run) moves nothing. The error
    // outcome keeps its role="alert" announcement and is left as it was.
    if (shownDeleteState.current === deleteState) return;
    shownDeleteState.current = deleteState;
    if (deleteState === "confirm") confirmHeadingRef.current?.focus();
    // Without the scroll: going back happens on its own when new data was saved in another tab.
    else if (deleteState === "idle") deleteButtonRef.current?.focus({ preventScroll: true });
    else if (deleteState === "done") doneStatusRef.current?.focus();
  }, [deleteState]);

  function clearLearningData() {
    clearCropSamples();
    clearLabels();
    setCropTotal(cropSampleCount());
    setLabelTotal(labelCount());
  }

  function clearConsentLog() {
    clearConsentEvents();
    setConsentTotal(consentCount());
  }

  function clearCommerceLog() {
    clearCareIntents();
    clearCommerceClickEvents();
    setCareTotal(linkRecordCount());
  }

  function clearWeeklyLog() {
    clearHalfLog();
    // The shelf on /log shows typed products and ones started from a result, so both go.
    // The answers about those products go with them: no screen could show them again.
    sessionRemove(DEVICE_DATA_KEY.checkinDraft);
    for (const key of [DEVICE_DATA_KEY.skinLog, DEVICE_DATA_KEY.shelf, DEVICE_DATA_KEY.purchases, DEVICE_DATA_KEY.checkins]) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Storage refused; the counts are read back below, so they keep saying what is left.
      }
    }
    readCounts();
  }

  function clearScanRecord() {
    for (const key of [DEVICE_DATA_KEY.scanMemory, DEVICE_DATA_KEY.scanHistory]) {
      try {
        localStorage.removeItem(key);
      } catch {
        // As above.
      }
    }
    holdSavedReading();
    readCounts();
  }

  function clearDeviceData() {
    const remaining = clearAllDeviceData(DEVICE);
    readCounts();
    setDeleteState(remaining.length === 0 ? "done" : "error");
  }

  return (
    <main className="page page-top">
      <h1 className="d2">{t("사진과 데이터는 이렇게 사용해요")}</h1>
      <p className="body" style={{ marginTop: 10 }}>{on ? t("기본 촬영은 기기에서 처리해요. 서버로 보내는 것과 끄는 방법도 아래에 적었어요.") : t("기본 촬영은 기기에서 처리하고, 필요한 기능만 직접 선택할 수 있어요.")}</p>
      {phase === "announced" && <AdvanceNoticeText off={off} onJump={(event) => jumpTo(event, USAGE_SWITCH_ID)} />}

      <div style={{ marginTop: 20 }}>
        <Glance href="#device" title={t("기기에서 먼저 확인해요")} body={t("기본 촬영에서는 원본 사진을 외부로 보내거나 저장하지 않아요.")} />
        {on && (off
          ? <Glance href="#usage" title={t("이용 기록 보내기")} body={t("이 브라우저에서는 꺼 두었어요.")} />
          : <Glance href="#usage" title={t("이용 기록은 서버로 보내요")} body={t("ARU를 어떻게 쓰는지 세는 데만 써요. 이 화면에서 끌 수 있어요.")} />)}
        <Glance href="#chosen" title={on ? t("이 세 가지는 선택할 때만 써요") : t("선택한 기능만 사용해요")} body={t("AI 분석, 연구용 저장과 이메일 알림은 각각 따로 선택할 수 있어요.")} />
        <Glance href="#delete" title={t("언제든 관리할 수 있어요")} body={t("이 기기에 저장된 결과와 활동 기록을 확인하거나 삭제할 수 있어요.")} />
      </div>

      <section id="device" style={section}>
        <h2 className="d2">{t("이 기기에 남는 것")}</h2>

        <h3 className="d3" style={topic}>{t("기본 촬영")}</h3>
        <p className="body" style={line}>{t("기본 촬영은 이 기기에서 처리하고, 원본 전체 사진을 외부로 보내거나 저장하지 않아요.")}</p>
        {/* aru_scan_memory_v1 in localStorage (lib/scan-memory.ts). No request carries it. */}
        <p className="body" style={line}>{t("촬영할 때마다 사진에서 읽은 숫자를 이 브라우저에 최대 200번까지 남겨서, 다음 촬영을 평소와 비교할 때 써요. 이 비교 기록은 외부로 보내지 않아요.")}</p>
        <p className="body" style={line}>{t("비교용 숫자는 {compared}회분, 촬영 기록은 {scanned}개가 저장돼 있어요. 지워도 내 결과에 들어간 마지막 촬영은 남아요.", { compared: comparedTotal, scanned: scannedTotal })}</p>
        <div style={actions}>
          <ClearButton onClear={clearScanRecord} empty={comparedTotal + scannedTotal === 0}>{t("촬영 기록 지우기")}</ClearButton>
        </div>

        {/* The quiz answers, the type and the picks are worked out in the browser
            (lib/texture-type.ts, lib/recommend.ts); no request carries them. */}
        <h3 className="d3" style={topic}>{t("질문 답변과 추천")}</h3>
        <p className="body" style={line}>{t("질문에 답한 내용과 내 제형, 추천 제품은 이 브라우저 안에서 계산하고 저장해요. 답변은 외부로 보내지 않아요.")}</p>

        {/* aru_skin_log_v1 and aru_shelf_v1 in localStorage (lib/skin-log.ts). No request
            carries either one; the usage records say only that a week was saved and which one
            it is since the first. */}
        <h3 className="d3" style={topic}>{t("주간 기록과 화장대")}</h3>
        <p className="body" style={line}>{t("매주 남기는 답변, 직접 적은 제품 이름과 시작한 날은 이 브라우저에만 저장돼요. 이 내용은 외부로 보내지 않아요.")}</p>
        <p className="body" style={line}>{t("2주·4주 체크인에 남긴 답변도 이 브라우저에만 저장돼요.")}</p>
        <p className="body" style={line}>{t("저장된 주간 기록은 {weeks}주, 화장대에 있는 제품은 {items}개, 체크인 답변은 {checkins}개예요.", { weeks: weekTotal, items: shelfTotal, checkins: checkinTotal })}</p>
        <div style={actions}>
          <ClearButton onClear={clearWeeklyLog} empty={weekTotal + shelfTotal + checkinTotal === 0}>{t("주간 기록과 화장대 지우기")}</ClearButton>
        </div>

        {/* aru_funnel_events_v1 and aru_funnel_visitor_v1 in localStorage (lib/funnel.ts). */}
        <h3 className="d3" style={topic}>{t("이용 기록")}</h3>
        <p className="body" style={line}>{t("화면 이동과 버튼 누름 같은 이용 기록 최대 1,000개와 이 기기에서 만든 무작위 방문자 번호도 이 브라우저에 남아요. ‘모두 지우기’로 함께 지워져요.")}</p>
        <p className="body" style={line}>{on ? t("이용 기록 보내기가 켜져 있으면 그중 일부를 서버로 보내요.") : t("지금은 이 기록을 외부로 보내지 않아요.")}</p>

        {/* aru_friend_type_v1 in sessionStorage: one of eight type names (lib/share-type.ts). */}
        <h3 className="d3" style={topic}>{t("친구가 보낸 링크")}</h3>
        <p className="body" style={line}>{t("친구가 보낸 타입 링크를 열면 그 타입 이름과 페이지 언어만 이 탭에 남겨서, 내 결과와 비교하고 같은 언어로 보여드릴 때 써요. 누가 보냈는지는 저장하지 않아요.")}</p>
        {sending && <p className="body" style={line}>{t("친구 링크로 들어왔다는 사실은 이용 기록에 들어가요.")}</p>}

        <h3 className="d3" style={topic}>{t("제품·상담 링크")}</h3>
        <p className="body" style={line}>{t("제품 판매처 링크를 누르면 판매처와 링크를 누른 화면이 이 기기에 기록돼요. ‘제품과 상담 정보 보기’로 여는 화면에서는 어떤 제품이나 상담처의 어떤 링크인지와 언어도 함께 기록돼요. 링크 클릭은 구매를 뜻하지 않으며, ARU는 결제나 주문 정보를 저장하지 않아요.")}</p>
        {/* app/api/out: the redirect adds utm_* with the placement and the SKU to the shop's address. */}
        <p className="body" style={line}>{t("판매처로 넘어갈 때는 ARU 서버를 거쳐요. ARU에서 왔다는 표시, 제품 번호와 누른 화면이 주소에 함께 붙어요. 제품 화면에서는 화면 언어도 붙고, 일본어·중국어·아랍어 화면에서는 웹 검색 링크에도 붙어요.")}</p>
        {sending && <p className="body" style={line}>{t("판매처 링크라면 판매처와 누른 화면은 이용 기록으로도 보내고, 제품 화면에서는 언어도 함께 보내요.")}</p>}
        <p className="body" style={line}>{t("제품 사용 시작을 직접 기록하면 제품 ID, 이름과 시작 시각이 2주·4주 체크인을 위해 이 기기에 저장돼요.")}</p>
        <p className="body" style={line}>{t("현재 제품·상담 링크 기록은 {careTotal}개예요.", { careTotal })}</p>
        <div style={actions}>
          <ClearButton onClear={clearCommerceLog} empty={careTotal === 0}>{t("제품·상담 링크 기록 삭제")}</ClearButton>
        </div>
      </section>

      {/* There from the day the notice is complete, before anything is sent, so that the
          switch can be used in advance. Its own section, because nobody is asked before these
          are sent: it does not belong under "only if you choose". */}
      {notice && <UsageSection notice={notice} off={off} onSwitch={readMeasurement} />}

      <section id="chosen" style={section}>
        <h2 className="d2">{t("선택했을 때만 저장하거나 보내는 것")}</h2>

        <h3 className="d3" style={topic}>{t("선택한 AI 분석")}</h3>
        <p className="body" style={line}>{t("AI 분석을 선택한 촬영에서만 얼굴 부분 이미지가 Google Gemini 또는 OpenAI로 전송되며, 현재 추천을 만드는 데 사용돼요.")}</p>

        <h3 className="d3" style={topic}>{t("이메일 알림")}</h3>
        <p className="body" style={line}>{t("이메일 알림 기록에는 이메일, 동의 문구 버전과 발송 시각이 저장돼요. 해지하거나 마지막 알림을 보낸 뒤 30일 안에 삭제 대상이 됩니다.")}</p>

        <h3 className="d3" style={topic}>{t("연구용 저장")}</h3>
        <p className="body" style={line}>{t("연구용 저장을 선택하면 이 브라우저에 얼굴 부분 이미지를 최대 120개, 라벨과 사진에서 읽은 숫자, 촬영 품질 정보를 최대 500개까지 보관해요. 파일럿에서 별도로 동의한 연구 데이터의 서버 보존 기간은 기본 180일이에요.")}</p>
        <p className="body" style={line}>{t("현재 라벨 {labelTotal}개, 연구용 이미지 {imageTotal}개가 이 브라우저에 있어요.", { labelTotal, imageTotal: cropTotal })}</p>
        <div style={actions}>
          <button type="button" className="btn btn-line btn-sm" onClick={exportLabels} disabled={labelTotal === 0} style={action}>{t("라벨 JSONL 내보내기")}</button>
          <button type="button" className="btn btn-line btn-sm" onClick={exportCropSamples} disabled={cropTotal === 0} style={action}>{t("연구용 이미지 JSONL 내보내기")}</button>
          <ClearButton onClear={clearLearningData} empty={labelTotal + cropTotal === 0}>{t("연구용 데이터 삭제")}</ClearButton>
        </div>

        <h3 className="d3" style={topic}>{t("동의 기록")}</h3>
        <p className="body" style={line}>{t("현재 동의 문구 버전은 {CONSENT_VERSION}입니다. 이 기기에 동의 이벤트 {consentTotal}개가 저장되어 있어요. 이벤트에는 선택, 문구 버전, 시각, 파일럿 세션 정보가 포함됩니다.", { CONSENT_VERSION: SHOWN_VERSION, consentTotal })}</p>
        <div style={actions}>
          <button type="button" className="btn btn-line btn-sm" onClick={exportConsentEvents} disabled={consentTotal === 0} style={action}>{t("동의 기록 CSV 내보내기")}</button>
          <ClearButton onClear={clearConsentLog} empty={consentTotal === 0}>{t("동의 기록 삭제")}</ClearButton>
        </div>
      </section>

      <section id="delete" style={section}>
        <h2 className="d2">{t("지우는 방법")}</h2>
        <p className="body" style={line}>{t("이 기기에 저장된 결과와 활동 기록을 한 번에 지울 수 있어요.")}</p>
        {deleteState === "idle" && (
          <button ref={deleteButtonRef} type="button" className="btn btn-line" onClick={() => setDeleteState("confirm")} style={{ marginTop: 16 }}>
            {t("이 기기의 ARU 데이터 모두 지우기")}
          </button>
        )}
        {deleteState === "confirm" && (
          <div style={{ marginTop: 20, paddingTop: 20, borderTop: "1px solid var(--line)" }}>
            <h3 ref={confirmHeadingRef} tabIndex={-1} className="d3" style={{ outline: "none" }}>{t("이 기기의 데이터를 모두 지울까요?")}</h3>
            <p className="body" style={line}>{held ? t("촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림, 연구 서버 데이터, 이미 보낸 이용 기록은 포함되지 않아요.") : t("촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림과 연구 서버 데이터는 포함되지 않아요.")}</p>
            {(notice || held) && off && <p className="body" style={line}>{t("이용 기록 보내기는 꺼진 상태로 남아요.")}</p>}
            <p className="body" style={line}>{t("주간 기록과 화장대에 적은 제품도 함께 지워져요.")}</p>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 8, marginTop: 16 }}>
              <button type="button" className="btn btn-line" onClick={() => setDeleteState("idle")}>{t("취소")}</button>
              <button type="button" className="btn btn-ink" onClick={clearDeviceData}>{t("모두 지우기")}</button>
            </div>
          </div>
        )}
        {deleteState === "done" && <p ref={doneStatusRef} role="status" tabIndex={-1} style={{ outline: "none", margin: "16px 0 0", fontSize: 16, lineHeight: 1.6, fontWeight: 600, color: "var(--success)" }}>{t("이 기기에 저장된 ARU 데이터를 모두 지웠어요.")}</p>}
        {deleteState === "error" && (
          <div style={{ marginTop: 16 }}>
            <p role="alert" style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: "var(--alert)" }}>{t("일부 데이터를 삭제하지 못했어요. 브라우저 저장공간 권한을 확인한 뒤 다시 시도해 주세요.")}</p>
            <button type="button" className="btn btn-line" onClick={clearDeviceData} style={{ marginTop: 12 }}>{t("다시 삭제 시도")}</button>
          </div>
        )}

        <h3 className="d3" style={topic}>{t("서버 기록 삭제")}</h3>
        <p className="body" style={line}>{t("이 기기의 데이터를 지워도 이메일 알림과 연구 서버 기록은 삭제되지 않아요. 이메일은 받은 메일의 해지 링크로, 연구 데이터는 파일럿 운영자에게 참여자·세션 ID로 요청해 주세요.")}</p>
        {held && <p className="body" style={line}>{t("이미 보낸 이용 기록은 60일 안에 자동으로 지워져요.")}</p>}
        {held && !notice && <UsageContact {...MEASUREMENT_FACTS} />}
      </section>

      <hr className="rule" style={{ marginTop: 48 }} />
      <h2 className="d3" style={{ marginTop: 24 }}>{t("ARU는 화장품 선택을 도와드려요")}</h2>
      <p className="body" style={line}>{t("의료 진단이나 치료를 제공하지 않아요. 피부가 불편하거나 변화가 오래 이어지면 전문가와 상담해 주세요.")}</p>
      <nav aria-label={t("관련 링크")} style={{ display: "flex", flexWrap: "wrap", columnGap: 24, marginTop: 12 }}>
        <Link href="/survey" className="link">{t("내 제형 찾기")}</Link>
        <Link href="/care" className="link">{t("제품과 상담 정보 보기")}</Link>
      </nav>
    </main>
  );
}

/** One line of the answer; the heading jumps to the part of the page that spells it out. */
function Glance({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <div style={{ padding: "10px 0 16px", borderTop: "1px solid var(--line)" }}>
      <h2><a href={href} className="link" style={{ fontSize: 17 }} onClick={(event) => jumpTo(event, href.slice(1))}>{title}</a></h2>
      <p className="body">{body}</p>
    </div>
  );
}

/**
 * Deletes one kind of record. The count it empties is written above it, so the page shows
 * the result; the status line says it to a screen reader. aria-disabled rather than
 * disabled, which would drop the focus of the button just pressed.
 */
function ClearButton({ empty, onClear, children }: { empty: boolean; onClear: () => void; children: string }) {
  const [cleared, setCleared] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn btn-line btn-sm"
        aria-disabled={empty}
        onClick={() => {
          if (empty) return;
          onClear();
          setCleared(true);
        }}
        style={action}
      >
        {children}
      </button>
      <span role="status" className="sr-only">{cleared && empty ? t("지웠어요.") : ""}</span>
    </>
  );
}

const section: React.CSSProperties = { marginTop: 56, scrollMarginTop: 20 };
const topic: React.CSSProperties = { marginTop: 32 };
const line: React.CSSProperties = { marginTop: 8 };
const actions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 };
const action: React.CSSProperties = { width: "auto" };
