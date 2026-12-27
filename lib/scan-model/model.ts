/**
 * Runs the scan model: each axis is one weighted sum of the inputs. No imports, so the
 * trainer (ml/scan-model) runs this same file.
 */
export const MODEL_AXES = ["oil", "redness", "texture"] as const;
export type ModelAxis = (typeof MODEL_AXES)[number];
export type PerAxis = Record<ModelAxis, number>;

export type ScanModelWeights = {
  version: string;
  /** The FEATURE_VERSION these weights were trained on. */
  features: string;
  /** Middle and spread of each input over the faces it was taught on. */
  mean: number[];
  std: number[];
  weights: Record<ModelAxis, number[]>;
  start: PerAxis;
  /** How much two photos of the same skin differ, measured by the trainer in light it never trained on. */
  wobble: { shot: PerAxis; day: PerAxis };
  /** How far the reading moves, on average, when the skin really moves a quarter of the scale. */
  worth: PerAxis;
};

export type ScanModelReading = {
  /** 0 to 1 on each axis is the least to the most of what the trainer rendered. A real face
   *  may land outside, and is not pulled back in: a reading stuck at the end of the scale
   *  could never show the next change. */
  value: PerAxis;
  /** Share of the inputs that fall outside what the model was trained on. */
  unfamiliar: number;
};

/** Beyond this many spreads from the training mean, an input is one the model never saw. */
const FAMILIAR = 3.5;
/** And past this many it stops counting for more. */
const FURTHEST = 5;

/** An input in spreads from the middle, as the weights expect it. */
export const standard = (value: number, mean: number, std: number) => Math.max(-FURTHEST, Math.min(FURTHEST, (value - mean) / std));

/** New inputs are only ever added at the end of the row, so an older model reads a newer row. */
export function runScanModel(model: Omit<ScanModelWeights, "version" | "wobble" | "worth">, row: readonly number[]): ScanModelReading {
  const inputs = model.mean.map((mean, i) => standard(row[i], mean, model.std[i]));
  const value = {} as PerAxis;
  for (const axis of MODEL_AXES) value[axis] = model.weights[axis].reduce((sum, weight, i) => sum + weight * inputs[i], model.start[axis]);
  return { value, unfamiliar: inputs.filter((z) => Math.abs(z) > FAMILIAR).length / inputs.length };
}
