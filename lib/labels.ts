import { DEVICE_DATA_KEY } from "./device-data";
import type { AgeBand } from "./tone-bands";

/**
 * Local feedback storage for calibration.
 *
 * Confirmed/corrected scans store numeric features, visible-attribute labels,
 * and optional capture metadata. Full-frame photos are never stored here.
 */

export type Attr = "oil" | "redness" | "pores";
export type LabelConfidence = "low" | "medium" | "high";

export type CaptureQualityMeta = {
  version: "2026-06-29.quality.v1";
  score: number;
  face: boolean;
  centered: boolean;
  distance: boolean;
  brightness: boolean;
  noGlare: boolean;
  steady: boolean;
  centerOffsetX?: number;
  centerOffsetY?: number;
  faceSize?: number;
  brightnessMean?: number;
  darkRatio?: number;
  hotRatio?: number;
  movement?: number;
  rejectReason?: string;
};

export type SampleMeta = {
  schemaVersion: "2026-06-29.label.v2";
  participantId?: string;
  sessionId?: string;
  round?: string;
  deviceId?: string;
  reviewerId?: string;
  scanIndex?: number;
  captureMode?: string;
  quality?: CaptureQualityMeta;
  consentVersion?: string;
  consentEventIds?: {
    aiAnalysis?: string;
    learningCrop?: string;
  };
  predictionSource?: string;
  modelVersion?: string;
  inputSchemaVersion?: string;
  analysisConfidence?: number;
  retakeRecommended?: boolean;
  initialPrediction?: Record<string, unknown>;
  finalPrediction?: Record<string, unknown>;
  labelConfidence?: LabelConfidence;
  /**
   * Whether the answer was given before the person saw the reading. Only "blind" rows can
   * tell whether a model is right: after the reading is shown most people tap "맞아요", and a
   * model checked against that is checked against the formula it should beat.
   */
  labelMode?: "blind" | "anchored";
  /** What the scan model reads from this photo (lib/scan-model/features.ts), so a labelled
   *  photo can teach and test it without the photo. Only with crop consent, and only on this
   *  device and in its JSONL export: lib/sync-payload.ts leaves it out. */
  scanInputs?: { version: string; row: number[] };
  correctionFlags?: Partial<Record<Attr, boolean>>;
  ungradable?: boolean;
  burst?: { frames: number; agreement: Partial<Record<Attr, number>> };
  /** Optional user observations outside the graded attrs (observation only — never severity grades). */
  observations?: { troubleSeen?: boolean };
  /**
   * Subgroup stratifier, recorded for model evaluation and never shown to the user.
   * Only present for consented pilot sessions that collected it; the consumer survey
   * does not ask for age.
   *
   * There used to be a `toneBand?: ToneBand` here too, documented as "derived on-device
   * from the ITA already measured during the scan", and no code path ever wrote it.
   * Removed 2026-09-20, which is the `populate it or delete it` the backlog asked for,
   * and deleting is the side that is safe: `resolve_tone_band` (ml/subgroups.py) PREFERS
   * a recorded band over recomputing one from `toneIta`, so a band written by one
   * generation of the formula would silently outrank the current definition of the
   * stratifier. That is exactly the drift docs/ita-guard-decision.md just closed in the
   * formula itself. The band is derived where it is consumed, from the `toneIta` the
   * scan records; `lib/tone-bands.ts:toneBandFromIta` is the on-device derivation and
   * nothing needs it stored next to the number it comes from.
   */
  ageBand?: AgeBand;
};

export const SCALES: Record<Attr, [string, string, string]> = {
  oil: ["유분 적음", "유분 약간", "유분 많음"],
  redness: ["붉은기 낮음", "붉은기 약간", "붉은기 뚜렷"],
  pores: ["결 매끈", "결 약간 보임", "결 뚜렷"],
};

export function toOrdinal(attr: Attr, value: string): number {
  const i = SCALES[attr].indexOf(value);
  return i < 0 ? 1 : i;
}

export type LabeledSample = {
  id?: string;
  ts: number;
  features: {
    shine: number;
    relRedness: number;
    cov: number;
    tzoneL: number;
    cheekL: number;
    cheekTexture?: number;
    tzoneSpecular?: number;
    cheekClipped?: number;
    cheekSamples?: number;
    tzoneSamples?: number;
    toneLstar?: number;
    toneIta?: number;
    /** Within-image indices (docs/label-free-axes.md). Optional: samples stored
     *  before roi-calibrated-2026-09-14 do not carry them. */
    toneSpread?: number;
    roughnessRatio?: number;
    blemishCount?: number;
    blemishDensity?: number;
  };
  labels: { oil: number; redness: number; pores: number };
  source: "confirmed" | "corrected";
  meta?: SampleMeta;
};

const KEY = DEVICE_DATA_KEY.labels;
const MAX_LOCAL_LABELS = 500;

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
}

export function saveLabel(sample: LabeledSample): boolean {
  if (typeof window === "undefined") return false;
  const all = getLabels();
  all.push({ ...sample, id: sample.id ?? uid() });
  try {
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX_LOCAL_LABELS)));
    return true;
  } catch {
    return false;
  }
}

/**
 * `Array.isArray` at the read, for the reason given in `lib/scan-history.ts` and in
 * docs/funnel-store-shape.md: a TRUNCATED value already self-healed through the catch,
 * while a value that PARSES to the wrong shape was handed back as written. Here that
 * reaches a RENDER — `app/scan/feedback.tsx` seeds state with
 * `useState(() => labelCount())`, a lazy initialiser, which runs during render and
 * has no try/catch of its own, so a stored `null` threw at `.length` there. Guarding at
 * the read is also what lets the next write repair the key.
 */
export function getLabels(): LabeledSample[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? (parsed as LabeledSample[]) : [];
  } catch {
    return [];
  }
}

export function labelCount(): number {
  return getLabels().length;
}

export function exportLabels() {
  const lines = getLabels().map((sample) => JSON.stringify(sample)).join("\n");
  const blob = new Blob([lines], { type: "application/x-ndjson" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `gyeol-labels-${getLabels().length}.jsonl`;
  a.click();
  URL.revokeObjectURL(url);
}

export function clearLabels() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY);
}
