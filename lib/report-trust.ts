import type { AnalysisSource, ConfidenceSignal, SkinReads } from "./skin";

export type ReportTrustTone = "trusted" | "survey-led" | "retake";

export type ReportTrustInput = {
  confidence: number;
  confidenceLabel: SkinReads["confidenceLabel"];
  retakeRecommended: boolean;
  retakeReasons: string[];
  source: AnalysisSource;
  signals: ConfidenceSignal[];
};

export type ReportTrust = {
  tone: ReportTrustTone;
  title: string;
  body: string;
  sourceLabel: string;
  checks: string[];
  reasons: string[];
};

const SOURCE_LABEL: Record<AnalysisSource, string> = {
  "roi-calibrated": "기기에서 확인",
  "vision-api": "기기 확인 + 선택한 AI 분석",
  "ml-model": "기기에서 확인",
};

// What a failed check says. "보류" read as still pending, when the photo had already failed it.
const FAILED: Record<string, string> = {
  조명: "조명 부족",
  반사: "반사 강함",
  "노출 여유": "사진이 너무 밝음",
  "피부 영역": "얼굴이 작게 찍힘",
};

function signalCheck(signal: ConfidenceSignal): string {
  if (signal.label.includes("빛") || signal.detail.includes("빛")) return signal.ok ? "빛 확인" : "빛이 너무 강함";
  if (signal.label.includes("흔들") || signal.detail.includes("흔들")) return signal.ok ? "흔들림 확인" : "흔들림 있음";
  if (signal.label.includes("샘플") || signal.detail.includes("샘플")) return signal.ok ? "피부 샘플 확인" : "피부 샘플 부족";
  return signal.ok ? `${signal.label} 확인` : (FAILED[signal.label] ?? `${signal.label} 확인 필요`);
}

export function buildReportTrust(reads: ReportTrustInput, scanApplied: boolean): ReportTrust {
  const reasons = reads.retakeReasons.slice(0, 3);
  // Held checks first (a stable sort keeps the order within each group): /report shows
  // only the first three chips, and buildSignals returns four, so a retake caused by the
  // fourth alone (피부 영역) used to show three passing chips and hide the one that failed.
  const ordered = reads.signals.slice(0, 4).sort((a, b) => Number(a.ok) - Number(b.ok));
  const checks = Array.from(new Set(ordered.map(signalCheck)));
  if (reads.retakeRecommended) {
    return {
      tone: "retake",
      title: "사진은 참고만 했어요",
      body: "사진이 충분히 선명하지 않아서 내 답변을 중심으로 정리했어요. 밝은 곳에서 정면으로 다시 촬영하면 피부 특징을 더 선명하게 확인할 수 있어요.",
      sourceLabel: SOURCE_LABEL[reads.source],
      checks,
      reasons,
    };
  }
  if (!scanApplied) {
    return {
      tone: "survey-led",
      title: "내 답변을 중심으로 정리했어요",
      body: "사진은 참고만 하고, 내가 답한 피부 타입과 고민, 예산을 중심으로 살펴봤어요.",
      sourceLabel: SOURCE_LABEL[reads.source],
      checks,
      reasons,
    };
  }
  return {
    tone: "trusted",
    title: "카메라에서 확인한 피부 특징도 참고했어요",
    body: "사진에서 확인한 특징을 내 답변과 함께 살펴보고 제품과 루틴을 정리했어요.",
    sourceLabel: SOURCE_LABEL[reads.source],
    checks,
    reasons,
  };
}
