import { DEVICE_DATA_KEY } from "./device-data";

/**
 * What the scan model remembers about one person, on this device only.
 *
 * Every usable scan leaves its numbers here (never the photo). They answer one question:
 * is today's reading different from before by more than this person's own photos differ
 * from each other? The size of that wobble starts from what the trainer measured on
 * rendered faces and is replaced by the person's own repeat photos as they come in, so the
 * answer gets sharper with use and nothing has to leave the device for it to.
 *
 * What is kept is what the model reads, not what it said. So when a better model ships it
 * reads the earlier photos again, and nobody's history starts over.
 */
export const MEMORY_AXES = ["oil", "redness", "texture"] as const;
export type MemoryAxis = (typeof MEMORY_AXES)[number];
type PerAxis = Record<MemoryAxis, number>;

/**
 * What the light did to a face: how bright and how blue each of its five parts is against
 * the whole, then the colour of the light, the grain of the picture and the size of the face.
 * `lines` is the strongest line across each cheek, which a pair of glasses draws.
 * Photos are only compared when these say they were taken in the same place.
 */
export type CaptureLight = { shade: number[]; tint: number[]; warmth: number; noise: number; cell: number; lines?: number[] };
/** One photo as kept: the model's inputs and the version that says what they mean. */
export type ScanMemoryEntry = { ts: number; version: string; row: number[] };
/** One photo as today's model reads it. */
export type ScanReading = { ts: number; value: PerAxis; light: CaptureLight };

const KEY = DEVICE_DATA_KEY.scanMemory;
const MAX = 200;
/** The starting wobble was measured on rendered faces. Nobody has measured real ones, which
 *  have more ways to differ, so it is doubled, and counts for no more than one of the
 *  person's own repeats. */
const PRIOR_DOUBT = 2;
const PRIOR_WEIGHT = 1;
/** How well the wobble is known before any repeat, in the degrees of freedom below. */
const KNOWN_AT_START = 4;
/** Three axes are tested at once, so each is held to 1 in 60 and not to 1 in 20: 2.4
 *  standard errors when the wobble is well known, and more while it rests on few photos
 *  (Student's t at that level, to within 0.15 from four degrees of freedom up). */
const bar = (known: number) => 2.4 * (1 + 2.5 / known);
/** "The same" is held to 1 in 20 on one side: 1.65 standard errors, as a share of 2.4. */
const RULED_OUT = 1.65 / 2.4;
/** "Usual" is the first six days of the last three months. The first and not the latest: a
 *  usual that follows the skin week by week would never notice a slow change. */
const USUAL_DAYS = 6;
const HOUR = 60 * 60 * 1000;
const USUAL_MS = 90 * 24 * HOUR;
/** Days this far apart teach the wobble. Next-day photos share the week's weather and the
 *  week's skin, so they look more alike than two photos of one usual weeks apart do. */
const APART_MS = 6 * 24 * HOUR;
/** What counts as "today's photos": the latest one and its retakes. A morning photo does not
 *  outvote the evening's. */
const RETAKE_MS = HOUR;

function isEntry(value: unknown): value is ScanMemoryEntry {
  if (typeof value !== "object" || value === null) return false;
  const { ts, version, row } = value as Record<string, unknown>;
  return Number.isFinite(ts) && typeof version === "string" && Array.isArray(row) && row.length > 0 && row.every(Number.isFinite);
}

export function getScanMemory(): ScanMemoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(isEntry).sort((a, b) => a.ts - b.ts) : [];
  } catch {
    return [];
  }
}

export function rememberScan(entry: ScanMemoryEntry): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(KEY, JSON.stringify([...getScanMemory(), entry].slice(-MAX)));
    return true;
  } catch {
    return false;
  }
}

/** The photos of each day the person took any, oldest first. A day is one look at the skin,
 *  however many photos it holds, and ends at four in the morning: photos on either side of
 *  midnight are the same look. */
export function byDay(log: ScanReading[]): ScanReading[][] {
  const days = new Map<string, ScanReading[]>();
  for (const row of log) {
    const day = new Date(row.ts - 4 * HOUR).toDateString();
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  return [...days.values()];
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

export type Wobble = {
  /** Photo to photo on one day. */
  shot: PerAxis;
  /** Day to day, in matching light, when the skin has not changed. */
  day: PerAxis;
};
export type LearnedWobble = Wobble & { repeats: number; steps: number };

/** What the middle size of the steps says about the spread behind them. The middle one, so
 *  that one real change, or one photo of somebody else, does not count as wobble. */
const spreadOf = (steps: number[]) => (steps.length ? middle(steps.map(Math.abs)) / (0.6745 * Math.SQRT2) : 0);
const blend = (start: number, learned: number, count: number) => Math.sqrt((PRIOR_WEIGHT * start ** 2 + count * learned ** 2) / (PRIOR_WEIGHT + count));

/**
 * The person's own wobble: the starting value, replaced by what their photos did as they
 * come in. `shot` is learned from neighbouring photos on one day, `day` from one day to the
 * next one about a week later: the moving range a control chart uses, because the two skins
 * behind neighbouring photos are the most alike.
 */
export function learnWobble(days: ScanReading[][], prior: Wobble): LearnedWobble {
  const shot = {} as PerAxis;
  const day = {} as PerAxis;
  const repeats = days.reduce((n, photos) => n + photos.length - 1, 0);
  const spaced = days.slice(0, 1);
  for (const photos of days) if (photos[0].ts - spaced[spaced.length - 1][0].ts >= APART_MS) spaced.push(photos);
  const steps = Math.max(0, spaced.length - 1);
  for (const axis of MEMORY_AXES) {
    const start = PRIOR_DOUBT * prior.shot[axis];
    // Two photos minutes apart cannot differ by much more than this. When they do, the face
    // is another one or has make-up on, and that is not wobble.
    const within = spreadOf(days.flatMap((photos) => photos.slice(1).map((row, i) => row.value[axis] - photos[i].value[axis])));
    shot[axis] = blend(start, Math.min(within, 2 * start), repeats);
    const centres = spaced.map((photos) => mean(photos.map((row) => row.value[axis])));
    const between = spreadOf(centres.slice(1).map((value, i) => value - centres[i]));
    const fromShots = shot[axis] ** 2 * mean(spaced.map((photos) => 1 / photos.length));
    day[axis] = blend(PRIOR_DOUBT * prior.day[axis], Math.sqrt(Math.max(0, between ** 2 - fromShots)), steps);
  }
  return { shot, day, repeats, steps };
}

/** How much the strongest line on a cheek may differ between two photos, in log units. On
 *  rendered people 97 in 100 pairs of bare photos stay inside it, and it stops four in five of
 *  the changes that putting glasses on made up. Tighter costs real changes: at 0.95 one real
 *  texture change in eight was lost. */
const LINE = 1.25;
const apart = (a: number[], b: number[]) => Math.sqrt(mean(a.map((v, i) => (v - b[i]) ** 2)));

/**
 * Whether two photos were taken in the same place, near enough for their numbers to be
 * compared. On rendered people it takes 90 in 100 pairs of weeks at one place, 82 in 100
 * when the skin really changed between them, and 5 in 100 pairs from two different places.
 */
export function sameLight(a: CaptureLight, b: CaptureLight): boolean {
  return (
    apart(a.shade, b.shade) <= 0.12 &&
    apart(a.tint, b.tint) <= 0.08 &&
    Math.abs(a.warmth - b.warmth) <= 0.15 &&
    Math.abs(a.noise - b.noise) <= 0.5 &&
    Math.abs(a.cell - b.cell) <= 0.25 &&
    // Glasses in one photo and not in the other, which read as rough skin. A photo kept
    // before these were measured passes.
    !a.lines?.some((v, i) => Math.abs(v - (b.lines?.[i] ?? v)) > LINE)
  );
}

export type Verdict = "up" | "down" | "same" | "unclear";
export type AxisChange = { verdict: Verdict; change: number; needed: number };
export type Comparison =
  /** Nothing from another day in the last three months: today's photos are the start. */
  | { state: "first" }
  /** There is, but not in this light or from this distance. */
  | { state: "light" }
  /** Against the photos taken between these two times. */
  | { state: "compared"; from: number; to: number; axes: Record<MemoryAxis, AxisChange> };

/**
 * Today's photos against the person's usual, or why the two cannot be compared.
 *
 * `worth` is the model's own answer to a skin that moved a quarter of the scale. A change is
 * said when it is beyond the wobble and at least half of that. "The same" is said only when
 * what was seen rules a move of that size out. In between nothing is claimed, so an axis the
 * model follows weakly stays "unclear" and never tells anyone that nothing changed.
 */
export function compareWithUsual(log: ScanReading[], { wobble: prior, worth }: { wobble: Wobble; worth: PerAxis }): Comparison {
  const latest = log.at(-1);
  if (!latest) return { state: "first" };
  const recent = byDay(log).filter((photos) => latest.ts - photos[0].ts <= USUAL_MS);
  if (recent.length < 2) return { state: "first" };
  const alike = recent.map((photos) => photos.filter((row) => sameLight(row.light, latest.light))).filter((photos) => photos.length);
  // The last day holds `latest`, which is alike to itself, so it is always the last one left.
  const now = alike[alike.length - 1].filter((row) => latest.ts - row.ts <= RETAKE_MS);
  const earlier = alike.slice(0, -1);
  if (!earlier.length) return { state: "light" };
  const usual = earlier.slice(0, USUAL_DAYS);
  // Without today's: a real change today must not widen the wobble it is held against.
  const wobble = learnWobble(earlier, prior);
  const axes = {} as Record<MemoryAxis, AxisChange>;
  for (const axis of MEMORY_AXES) {
    const centre = (photos: ScanReading[]) => mean(photos.map((row) => row.value[axis]));
    const change = centre(now) - mean(usual.map(centre));
    const shots = 1 / now.length + mean(usual.map((photos) => 1 / photos.length)) / usual.length;
    const needed = bar(KNOWN_AT_START + wobble.steps) * Math.sqrt(wobble.day[axis] ** 2 * (1 + 1 / usual.length) + wobble.shot[axis] ** 2 * shots);
    const size = Math.abs(change);
    const verdict = size > Math.max(needed, worth[axis] / 2) ? (change > 0 ? "up" : "down") : size + RULED_OUT * needed <= worth[axis] ? "same" : "unclear";
    axes[axis] = { change, needed, verdict };
  }
  return { state: "compared", from: usual[0][0].ts, to: usual[usual.length - 1][0].ts, axes };
}
