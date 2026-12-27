"use client";

import { useEffect, useRef } from "react";
import { t } from "@/lib/i18n/core";

// Bottom sheet with the capture tips and what happens to the photo. Presentational only.

function CaptureTips() {
  return (
    <>
      <h2 className="d3">{t("촬영 팁")}</h2>
      <p className="body" style={{ marginTop: 6 }}>{t("앞에서 드는 부드러운 빛, 정면 얼굴, 닦은 렌즈, 강한 반사 없는 상태가 가장 좋아요.")}</p>
    </>
  );
}

function PrivacyNotice({ staffMode }: { staffMode: boolean }) {
  return (
    <div style={{ marginTop: 26, fontSize: 15.5, lineHeight: 1.6, color: "var(--ink-soft)" }}>
      <h2 className="d3">{t("사진은 기기에서 먼저 확인해요. 사진 전송과 저장은 선택한 경우에만 진행됩니다.")}</h2>
      {/* `padding-inline-start`, not `paddingLeft`: the indent has to sit at the
          reading start, and under `dir=rtl` that is the right-hand side. */}
      <ul style={{ listStyle: "disc", margin: "10px 0 0", paddingInlineStart: 18 }}>
        <li>{t("기본 촬영은 이 기기에서 처리해요.")}</li>
        <li>{t("사진에서 읽은 숫자는 다음 촬영과 비교하려고 이 브라우저에 남겨요.")}</li>
        <li>{t("더 자세한 분석을 원할 때만 외부 AI 사용을 선택할 수 있어요.")}</li>
        <li>{t("연구용 저장은 파일럿 참여자에게만 별도로 안내해요.")}</li>
      </ul>
      {staffMode ? <p style={{ margin: "8px 0 0" }}>{t("파일럿 설정에 따라 연구용 저장 선택이 표시돼요.")}</p> : null}
      <a href="/privacy" className="link" style={{ marginTop: 8 }}>{t("사진과 데이터 사용 자세히 보기")}</a>
    </div>
  );
}

export function InfoSheet({ staffMode, onClose }: { staffMode: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // The dialog is aria-modal, yet focus stayed on the /scan button that opened it,
    // behind the sheet, and 닫기 unmounted itself so focus fell to <body> on close. Move
    // focus into the dialog on open and back to the opener on close. Its own effect with
    // no deps: /scan hands a new onClose on every render, and the effect below re-runs on
    // each one. The sheet mounts only when opened, so page load moves nothing, and Strict
    // Mode's mount, cleanup, mount ends with focus in the dialog and the same opener.
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t("촬영 팁과 동의 안내")}
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgb(20 23 26 / 0.5)", zIndex: 60, display: "flex", alignItems: "flex-end", justifyContent: "center" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: "var(--paper)", width: "100%", maxWidth: 560, borderRadius: "16px 16px 0 0", padding: "26px var(--gutter) calc(20px + env(safe-area-inset-bottom))", maxHeight: "85dvh", overflowY: "auto" }}
      >
        <CaptureTips />
        <PrivacyNotice staffMode={staffMode} />
        <button type="button" onClick={onClose} className="btn btn-ink" style={{ marginTop: 18 }}>
          {t("닫기")}
        </button>
      </div>
    </div>
  );
}
