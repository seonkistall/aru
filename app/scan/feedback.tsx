import { useState } from "react";
import { t } from "@/lib/i18n/core";
import { cropSampleCount, exportCropSamples, saveCropSample } from "@/lib/crops";
import { exportLabels, labelCount, saveLabel, SCALES, toOrdinal, type Attr, type SampleMeta } from "@/lib/labels";
import { commitFeedbackSample, type FeedbackCommitResult } from "@/lib/feedback-storage";
import type { SkinReads } from "@/lib/skin";

// Post-scan confirm/correct step that captures the user's ground-truth label
// (and optional consented learning crop) for the ML data flywheel.
export function Feedback({ reads, cropDataUrl, captureMeta }: { reads: SkinReads; cropDataUrl: string | null; captureMeta: SampleMeta | null }) {
  const init = {
    oil: toOrdinal("oil", reads.oil.value),
    redness: toOrdinal("redness", reads.redness.value),
    pores: toOrdinal("pores", reads.pores.value),
  };
  const [stage, setStage] = useState<"ask" | "correcting" | "done">("ask");
  const [labels, setLabels] = useState(init);
  const [troubleSeen, setTroubleSeen] = useState(false);
  const [count, setCount] = useState(() => labelCount());
  const [cropCount, setCropCount] = useState(() => cropSampleCount());
  const [saveResult, setSaveResult] = useState<FeedbackCommitResult | null>(null);

  function commit(source: "confirmed" | "corrected", finalLabels: typeof init) {
    const meta: SampleMeta | undefined = captureMeta
      ? {
          ...captureMeta,
          labelConfidence: source === "confirmed" ? (reads.retakeRecommended ? "low" : "medium") : "high",
          correctionFlags: source === "corrected"
            ? {
                oil: finalLabels.oil !== init.oil,
                redness: finalLabels.redness !== init.redness,
                pores: finalLabels.pores !== init.pores,
              }
            : undefined,
          ungradable: reads.retakeRecommended && source === "confirmed",
          observations: troubleSeen ? { troubleSeen: true } : undefined,
        }
      : undefined;
    const sample = { ts: Date.now(), features: reads.raw, labels: finalLabels, source, meta };
    const result = commitFeedbackSample({ sample, cropDataUrl }, { saveLabel, saveCropSample, labelCount, cropSampleCount });
    setSaveResult(result);
    setCount(result.labelCount);
    setCropCount(result.cropCount);
    setStage("done");
  }

  const attrs: { key: Attr; label: string }[] = [
    { key: "oil", label: "유분" },
    { key: "redness", label: "붉은기" },
    { key: "pores", label: "모공" },
  ];

  return (
    <section style={{ marginTop: 44 }}>
      {stage === "ask" && (
        <>
          <h2 className="d3">{t("이 결과가 실제 피부와 비슷한가요?")}</h2>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" className="btn btn-line btn-sm" onClick={() => commit("confirmed", init)}>{t("맞아요")}</button>
            <button type="button" className="btn btn-line btn-sm" onClick={() => setStage("correcting")}>{t("조금 달라요")}</button>
          </div>
        </>
      )}

      {stage === "correcting" && (
        <>
          <h2 className="d3">{t("실제 느낌에 맞게 고쳐주세요.")}</h2>
          <div style={{ marginTop: 8 }}>
            {attrs.map(({ key, label }) => (
              <div key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
                <span style={{ fontSize: 15.5, color: "var(--ink)" }}>{t(label)}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button type="button" className="chip" aria-label={t("낮추기")} onClick={() => setLabels((l) => ({ ...l, [key]: Math.max(0, l[key] - 1) }))}>-</button>
                  <span style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", width: 108, textAlign: "center" }}>{t(SCALES[key][labels[key]])}</span>
                  <button type="button" className="chip" aria-label={t("높이기")} onClick={() => setLabels((l) => ({ ...l, [key]: Math.min(2, l[key] + 1) }))}>+</button>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-line btn-sm" style={{ marginTop: 14 }} onClick={() => commit("corrected", labels)}>{t("저장")}</button>
        </>
      )}

      {stage !== "done" && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: "var(--tap-min)", marginTop: 8, fontSize: 15, color: "var(--ink)", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={troubleSeen}
            onChange={(e) => setTroubleSeen(e.target.checked)}
            style={{ accentColor: "var(--ink)", width: 20, height: 20, margin: 0, flexShrink: 0 }}
          />
          <span>{t("트러블 흔적도 보였어요")} <span style={{ color: "var(--text-muted)" }}>{t("선택 · 관찰 기록용")}</span></span>
        </label>
      )}

      {stage === "done" && (
        <>
          <p style={{ margin: 0, fontSize: 15.5, lineHeight: 1.55, color: saveResult?.ok === false ? "var(--alert)" : "var(--ink)" }}>
            {saveResult
              ? saveResult.ok
                ? t("고마워요. {count}번째 피부 피드백이에요.", { count: saveResult.labelCount })
                : t("저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.")
              : t("고마워요. {count}번째 피부 피드백이에요.", { count })}
          </p>
          {cropDataUrl && saveResult?.cropSaved !== false && (
            <p className="small" style={{ marginTop: 4 }}>{t("학습용 크롭 {count}개가 이 기기에 저장되어 있어요.", { count: cropCount })}</p>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" className="btn btn-line btn-sm" onClick={exportLabels}>{t("라벨 내보내기")}</button>
            {cropDataUrl && <button type="button" className="btn btn-line btn-sm" onClick={exportCropSamples}>{t("크롭 내보내기")}</button>}
          </div>
        </>
      )}
    </section>
  );
}
