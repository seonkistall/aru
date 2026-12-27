import { t } from "@/lib/i18n/core";

type ScanControlsProps = {
  aiConsent: boolean;
  datasetConsent: boolean;
  autoCapture: boolean;
  onAiConsentChange: (value: boolean) => void;
  onDatasetConsentChange: (value: boolean) => void;
  onAutoCaptureChange: (value: boolean) => void;
  onInfoOpen: () => void;
};

export function ScanControls({
  aiConsent,
  datasetConsent,
  autoCapture,
  onAiConsentChange,
  onDatasetConsentChange,
  onAutoCaptureChange,
  onInfoOpen,
}: ScanControlsProps) {
  return (
    <section style={{ marginTop: 28 }} aria-labelledby="scan-options-title">
      <h2 id="scan-options-title" className="d3">{t("촬영 옵션")}</h2>
      <p className="small" style={{ margin: "4px 0 8px" }}>{t("사진은 기기에서 먼저 확인해요")}</p>
      <ToggleRow
        label={t("자동 촬영")}
        detail={t("조건이 맞으면 3초 카운트다운 후 촬영")}
        checked={autoCapture}
        onChange={onAutoCaptureChange}
      />
      <ToggleRow
        label={t("더 자세한 AI 분석")}
        detail={t("선택한 경우에만 외부 AI를 사용해요")}
        checked={aiConsent}
        onChange={onAiConsentChange}
      />
      <ToggleRow
        label={t("연구용 저장")}
        detail={t("파일럿 참여자에게만 별도로 안내해요")}
        checked={datasetConsent}
        onChange={onDatasetConsentChange}
      />
      <button type="button" onClick={onInfoOpen} className="link link-muted" style={{ marginTop: 6 }}>
        {t("사진과 데이터 사용 자세히 보기")}
      </button>
    </section>
  );
}

function ToggleRow({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label style={{ display: "flex", alignItems: "flex-start", gap: 12, minHeight: "var(--tap-min)", padding: "13px 0", borderBottom: "1px solid var(--line)", cursor: "pointer" }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        style={{ accentColor: "var(--ink)", width: 22, height: 22, margin: "1px 0 0", flexShrink: 0 }}
      />
      <span>
        <span style={{ display: "block", fontSize: 16, fontWeight: 600, lineHeight: 1.45, color: "var(--ink)" }}>{label}</span>
        <span style={{ display: "block", marginTop: 2, fontSize: 14, lineHeight: 1.45, color: "var(--text-muted)" }}>{detail}</span>
      </span>
    </label>
  );
}
