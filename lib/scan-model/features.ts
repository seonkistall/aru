/**
 * The numbers the scan model reads from one frame.
 *
 * No imports, on purpose: the browser and the trainer (ml/scan-model) run this same file,
 * so the two cannot drift apart. What a number means never changes, and none is moved or
 * taken out: a new one goes at the end of the row. Then today's model still reads the row and
 * can be held against the next one, and answers people already gave still count
 * (ml/scan-model/loop.mjs refuses anything else). A photo kept on a phone earlier lacks the
 * new number, so everyone's comparison starts over once: add several at a time, or none.
 *
 * Each patch of skin is resampled to a grid whose cell is a fixed share of the face width,
 * so a number means the same on a 480-pixel and a 1080-pixel frame. The slow slope of
 * brightness across each patch is removed before its detail is measured, so light from one
 * side is not read as skin texture, which is what the published formula did.
 */
export type FeatureFrame = { data: Uint8ClampedArray; width: number; height: number };
type Point = { x: number; y: number };

export const FEATURE_VERSION = "scan-features-1";

/** Landmark points (MediaPipe face mesh), one patch of skin around each. */
const REGIONS = {
  forehead: [151, 9, 108, 337],
  nose: [195, 5, 4],
  left: [50, 101, 118, 205, 36],
  right: [280, 330, 347, 425, 266],
  chin: [199, 200, 175],
} as const;
type Region = keyof typeof REGIONS;
const KEYS = Object.keys(REGIONS) as Region[];

/** A forehead patch this much darker or busier than the rest of the face (in log units) is
 *  hair. On the one real portrait checked, skin stayed inside both and a fringe outside. */
const HAIR_DARKER = 0.7;
const HAIR_BUSIER = 0.9;

/** Cells along one side of a patch, and the patch's side as a share of the face width. */
const CELLS = 17;
const PATCH = 0.062;

export const FEATURE_NAMES: readonly string[] = [
  ...KEYS.flatMap((key) => ["lum", "rg", "bg", "fine", "mid", "skew", "glint", "wash"].map((name) => `${key}.${name}`)),
  "face.rg", "face.bg", "face.lum", "noise", "sideways", "slope", "yaw", "pitch", "cell", "clipped", "redGap", "shineGap", "fineGap",
];

/** The inputs that say where a photo was taken more than whose skin it shows. */
export function captureLight(row: readonly number[]): { shade: number[]; tint: number[]; warmth: number; noise: number; cell: number } {
  const input = (name: string) => row[FEATURE_NAMES.indexOf(name)];
  return { shade: KEYS.map((key) => input(`${key}.lum`)), tint: KEYS.map((key) => input(`${key}.bg`)), warmth: input("face.bg"), noise: input("noise"), cell: input("cell") };
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const log = (v: number) => Math.log(Math.max(v, 1e-4));
const within = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

type Patch = {
  lum: number; rg: number; bg: number;
  /** Detail one cell wide, and two to six cells wide (log of the spread). */
  fine: number; mid: number;
  skew: number;
  /** How far the brightest twentieth stands above the middle. */
  glint: number;
  /** How the colour moves with brightness: a glint washes red out, a shadow does not. */
  wash: number;
  /** Colour speckle one cell wide, which is the camera's and not the skin's. */
  noise: number;
  clipped: number;
};

/** Removes the mean and the straight slope of a grid in place; returns the mean. */
function flatten(grid: Float64Array): number {
  const middle = (CELLS - 1) / 2;
  let sum = 0;
  let slopeX = 0;
  let slopeY = 0;
  let squares = 0;
  for (let j = 0; j < CELLS; j += 1) {
    for (let i = 0; i < CELLS; i += 1) {
      const v = grid[j * CELLS + i];
      sum += v;
      slopeX += v * (i - middle);
      slopeY += v * (j - middle);
      squares += (i - middle) ** 2;
    }
  }
  const mean = sum / grid.length;
  for (let j = 0; j < CELLS; j += 1) {
    for (let i = 0; i < CELLS; i += 1) grid[j * CELLS + i] -= mean + (slopeX / squares) * (i - middle) + (slopeY / squares) * (j - middle);
  }
  return mean;
}

/** Mean of the cells within `radius`, clipped at the patch's edge. */
function blur(grid: Float64Array, radius: number): Float64Array {
  const out = new Float64Array(grid.length);
  for (let j = 0; j < CELLS; j += 1) {
    for (let i = 0; i < CELLS; i += 1) {
      let sum = 0;
      let count = 0;
      for (let y = Math.max(0, j - radius); y <= Math.min(CELLS - 1, j + radius); y += 1) {
        for (let x = Math.max(0, i - radius); x <= Math.min(CELLS - 1, i + radius); x += 1) {
          sum += grid[y * CELLS + x];
          count += 1;
        }
      }
      out[j * CELLS + i] = sum / count;
    }
  }
  return out;
}

function readPatch({ data, width, height }: FeatureFrame, cx: number, cy: number, side: number): Patch | null {
  const left = cx - side / 2;
  const top = cy - side / 2;
  if (left < 0 || top < 0 || left + side >= width || top + side >= height) return null;
  const n = CELLS * CELLS;
  const lum = new Float64Array(n);
  const chroma = new Float64Array(n);
  let red = 0;
  let green = 0;
  let blue = 0;
  let clipped = 0;
  let seen = 0;
  for (let j = 0; j < CELLS; j += 1) {
    const y0 = Math.floor(top + (j / CELLS) * side);
    const y1 = Math.max(y0 + 1, Math.floor(top + ((j + 1) / CELLS) * side));
    for (let i = 0; i < CELLS; i += 1) {
      const x0 = Math.floor(left + (i / CELLS) * side);
      const x1 = Math.max(x0 + 1, Math.floor(left + ((i + 1) / CELLS) * side));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const at = (y * width + x) * 4;
          r += LINEAR[data[at]];
          g += LINEAR[data[at + 1]];
          b += LINEAR[data[at + 2]];
          if (data[at] >= 254 || data[at + 1] >= 254 || data[at + 2] >= 254) clipped += 1;
        }
      }
      const pixels = (y1 - y0) * (x1 - x0);
      seen += pixels;
      r /= pixels;
      g /= pixels;
      b /= pixels;
      red += r;
      green += g;
      blue += b;
      lum[j * CELLS + i] = log(0.2126 * r + 0.7152 * g + 0.0722 * b);
      chroma[j * CELLS + i] = log(r + 0.01) - log(g + 0.01);
    }
  }
  const mean = flatten(lum);
  flatten(chroma);
  const near = blur(lum, 1);
  const wide = blur(lum, 3);
  const chromaNear = blur(chroma, 1);
  let fine = 0;
  let mid = 0;
  let noise = 0;
  let second = 0;
  let third = 0;
  let cross = 0;
  for (let k = 0; k < n; k += 1) {
    fine += (lum[k] - near[k]) ** 2;
    mid += (near[k] - wide[k]) ** 2;
    noise += (chroma[k] - chromaNear[k]) ** 2;
    second += near[k] ** 2;
    third += near[k] ** 3;
    cross += near[k] * chromaNear[k];
  }
  const sorted = Float64Array.from(near).sort();
  return {
    lum: mean,
    rg: log(red / n) - log(green / n),
    bg: log(blue / n) - log(green / n),
    fine: log(Math.sqrt(fine / n)),
    mid: log(Math.sqrt(mid / n)),
    skew: third / n / Math.max(1e-7, (second / n) ** 1.5),
    glint: sorted[Math.floor(n * 0.95)] - sorted[n >> 1],
    wash: cross / Math.max(1e-5, second),
    noise: log(Math.sqrt(noise / n)),
    clipped: clipped / seen,
  };
}

/** One row of numbers for one frame, or null when the face is too small or not fully in it. */
export function scanFeatures(frame: FeatureFrame, landmarks: readonly Point[]): number[] | null {
  const { width, height } = frame;
  const earA = landmarks[234];
  const earB = landmarks[454];
  const crown = landmarks[10];
  const jaw = landmarks[152];
  const tip = landmarks[4];
  if (!earA || !earB || !crown || !jaw || !tip) return null;
  const faceWidth = Math.hypot((earA.x - earB.x) * width, (earA.y - earB.y) * height);
  const side = faceWidth * PATCH;
  if (!(side >= CELLS * 0.75)) return null;

  const found = {} as Record<Region, Patch[]>;
  for (const key of KEYS) {
    found[key] = REGIONS[key].flatMap((index) => {
      const point = landmarks[index];
      const patch = point ? readPatch(frame, point.x * width, point.y * height, side) : null;
      return patch ? [patch] : [];
    });
    if (found[key].length < 2) return null;
  }
  const rest = KEYS.filter((key) => key !== "forehead").flatMap((key) => found[key]);
  const usual = { lum: median(rest.map((patch) => patch.lum)), fine: median(rest.map((patch) => patch.fine)) };
  const bare = found.forehead.filter((patch) => patch.lum > usual.lum - HAIR_DARKER && patch.fine < usual.fine + HAIR_BUSIER);
  // A fringe over all of it leaves the nose to speak for the middle of the face.
  found.forehead = bare.length ? bare : found.nose;

  const region = {} as Record<Region, Patch>;
  for (const key of KEYS) {
    // The middle patch, so one spot, hair or shadow does not speak for the region.
    region[key] = Object.fromEntries((Object.keys(found[key][0]) as (keyof Patch)[]).map((name) => [name, median(found[key].map((patch) => patch[name]))])) as Patch;
  }

  const all = KEYS.map((key) => region[key]);
  const mean = (name: keyof Patch) => all.reduce((sum, patch) => sum + patch[name], 0) / all.length;
  const lum = mean("lum");
  const rg = mean("rg");
  const bg = mean("bg");
  const { forehead, nose, left, right, chin } = region;
  const row = [
    ...all.flatMap((patch) => [patch.lum - lum, patch.rg - rg, patch.bg - bg, patch.fine, patch.mid, within(patch.skew, 3), patch.glint, within(patch.wash, 3)]),
    rg,
    bg,
    lum,
    mean("noise"),
    Math.abs(left.lum - right.lum),
    forehead.lum - chin.lum,
    Math.abs((tip.x - (earA.x + earB.x) / 2) * width) / faceWidth,
    ((tip.y - (crown.y + jaw.y) / 2) * height) / faceWidth,
    log(side / CELLS),
    mean("clipped"),
    (left.rg + right.rg) / 2 - forehead.rg,
    (forehead.glint + nose.glint) / 2 - (left.glint + right.glint) / 2,
    (left.fine + right.fine) / 2 - mean("noise"),
  ];
  return row.every(Number.isFinite) ? row : null;
}
