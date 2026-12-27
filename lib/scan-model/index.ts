import type { ScanMemoryEntry, ScanReading } from "@/lib/scan-memory";
import { captureLight, FEATURE_NAMES, FEATURE_VERSION, scanFeatures, type FeatureFrame } from "./features";
import { runScanModel, type ScanModelWeights } from "./model";

/**
 * ARU's own scan model, on the device.
 *
 * It was taught on rendered faces only (ml/scan-model), so it does not replace the published
 * reading: that waits for the gate in public/models/visible-attributes/manifest.json, which
 * needs labelled photos of real people. What it is used for is the comparison in
 * lib/scan-memory.ts, where every number is held against the same person's own photos.
 */
type Point = { x: number; y: number };

/** More than this share of inputs unlike anything rendered, and the reading is dropped. On
 *  the test people 99 readings in 100 are at or below 0.075; a blank frame is at 0.25. */
const MAX_UNFAMILIAR = 0.2;

let pending: Promise<ScanModelWeights | null> | null = null;

/** Its weights, fetched once and only on /scan. Null when they do not fit this build. */
export function loadScanModel(): Promise<ScanModelWeights | null> {
  pending ??= import("./weights.json")
    .then((file) => file.default as ScanModelWeights)
    .then((model) => (model.features === FEATURE_VERSION && model.mean.length <= FEATURE_NAMES.length ? model : null))
    .catch(() => {
      // A dropped connection. Asked for again on the next photo.
      pending = null;
      return null;
    });
  return pending;
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * What the model reads from a burst: the middle of its frames on every input, so one bad
 * frame does not decide. Kept on the device for the next comparison and beside a label.
 */
export function scanInputs(frames: { imageData: FeatureFrame; landmarks: readonly Point[] }[]): Omit<ScanMemoryEntry, "ts"> | undefined {
  const rows = frames.flatMap((frame) => {
    const row = scanFeatures(frame.imageData, frame.landmarks);
    return row ? [row] : [];
  });
  if (!rows.length) return undefined;
  return { version: FEATURE_VERSION, row: rows[0].map((_, i) => Number(middle(rows.map((row) => row[i])).toPrecision(5))) };
}

/** A kept photo as this model reads it. Null for one kept before an input this model needs,
 *  or unlike a face. */
export function readScan(model: ScanModelWeights, { ts, version, row }: ScanMemoryEntry): ScanReading | null {
  if (version !== model.features || row.length < model.mean.length) return null;
  const { value, unfamiliar } = runScanModel(model, row);
  return unfamiliar <= MAX_UNFAMILIAR ? { ts, value, light: captureLight(row) } : null;
}
