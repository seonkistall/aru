/**
 * The eight texture types: what a visitor's answers (and a usable scan) say about
 * their skin, named after the cosmetic texture that behaves the same way.
 *
 * Three yes/no axes, 2 x 2 x 2:
 *   shine   how quickly the T-zone turns shiny        answers + camera
 *   thirst  whether skin feels tight underneath       answers only
 *   quick   how quickly it reacts to something new    answers + camera (redness)
 *
 * `thirst` never takes a camera input: a moisture level is not in an RGB frame, and the
 * product must not present it as a camera reading (AGENTS.md, pitfall 16). A scan the
 * recommender would set aside is set aside here too, through the same `shouldApplyScan`.
 *
 * This is a cosmetic preference label, not a skin condition. No type is better or worse,
 * and nothing here says what a product will do.
 */
import { shouldApplyScan, type ScanReads, type Survey } from "./recommend";
import type { SkinType } from "./skus";

export const TEXTURE_KEYS = ["watergel", "jelly", "dew", "foam", "cream", "balm", "milk", "cotton"] as const;
export type TextureKey = (typeof TEXTURE_KEYS)[number];

export type Axis = "shine" | "thirst" | "quick";
export type AxisScores = Record<Axis, number>;

/** The three feel questions of the quiz, each stored as the index of the option picked. */
export type FeelAnswers = {
  /** 30 minutes after washing with nothing on: very tight / cheeks tight / comfortable / already shiny */
  bare: 0 | 1 | 2 | 3;
  /** 3 p.m. T-zone: still matte / a little glow / shiny / shiny but tight underneath */
  noon: 0 | 1 | 2 | 3;
  /** Something new on the skin: nothing happens / tingles sometimes / turns red often */
  react: 0 | 1 | 2;
};

export type TextureResult = {
  key: TextureKey;
  /** 0-100 per axis, for the three gauges. 50 is the line between the two sides. */
  scores: AxisScores;
  /** Which axes the camera reading moved; the report says so beside the gauge. */
  fromCamera: Axis[];
};

const BY_AXES: Record<string, TextureKey> = {
  "110": "watergel",
  "111": "jelly",
  "100": "dew",
  "101": "foam",
  "010": "cream",
  "011": "balm",
  "000": "milk",
  "001": "cotton",
};

export function textureFromAxes(axes: Record<Axis, boolean>): TextureKey {
  return BY_AXES[(axes.shine ? "1" : "0") + (axes.thirst ? "1" : "0") + (axes.quick ? "1" : "0")];
}

/** Which side of each line a type sits on. */
export function axesOf(key: TextureKey): Record<Axis, boolean> {
  const bits = Object.keys(BY_AXES).find((code) => BY_AXES[code] === key) ?? "000";
  return { shine: bits[0] === "1", thirst: bits[1] === "1", quick: bits[2] === "1" };
}

const FEEL: { bare: AxisScores[]; noon: AxisScores[]; react: number[] } = {
  bare: [
    { shine: -22, thirst: 34, quick: 0 },
    { shine: 4, thirst: 22, quick: 0 },
    { shine: -6, thirst: -26, quick: 0 },
    { shine: 24, thirst: -12, quick: 0 },
  ],
  noon: [
    { shine: -26, thirst: 0, quick: 0 },
    { shine: -4, thirst: -10, quick: 0 },
    { shine: 26, thirst: -8, quick: 0 },
    // Said outright, so it keeps the tight side even where bare skin felt comfortable (-26).
    { shine: 26, thirst: 30, quick: 0 },
  ],
  react: [-32, 12, 36],
};

// A survey answered before the feel questions existed carries only the type chip.
const FROM_TYPE: Record<SkinType, AxisScores> = {
  지성: { shine: 30, thirst: -14, quick: -10 },
  복합성: { shine: 18, thirst: 18, quick: -10 },
  건성: { shine: -28, thirst: 30, quick: -10 },
  민감성: { shine: -10, thirst: 10, quick: 34 },
  중성: { shine: -12, thirst: -20, quick: -20 },
};

export function isFeelAnswers(value: unknown): value is FeelAnswers {
  if (typeof value !== "object" || value === null) return false;
  const feel = value as Record<string, unknown>;
  const within = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
  return within(feel.bare, 3) && within(feel.noon, 3) && within(feel.react, 2);
}

export function isTextureKey(value: unknown): value is TextureKey {
  return typeof value === "string" && (TEXTURE_KEYS as readonly string[]).includes(value);
}

/** The skin-type chip the recommender scores on, worked out from the feel questions. */
export function skinTypeFrom(feel: FeelAnswers): SkinType {
  const shiny = feel.noon >= 2 || feel.bare === 3;
  const tight = feel.bare <= 1 || feel.noon === 3;
  if (feel.react === 2 && !shiny) return "민감성";
  if (shiny && tight) return "복합성";
  if (shiny) return "지성";
  if (tight) return "건성";
  return "중성";
}

const clamp = (n: number) => Math.max(4, Math.min(96, Math.round(n)));

export function textureType(survey: Pick<Survey, "type" | "concerns"> & { feel?: unknown }, scan: ScanReads = null): TextureResult {
  const feel = isFeelAnswers(survey.feel) ? survey.feel : null;
  const base = feel
    ? {
        shine: FEEL.bare[feel.bare].shine + FEEL.noon[feel.noon].shine,
        thirst: FEEL.bare[feel.bare].thirst + FEEL.noon[feel.noon].thirst,
        quick: FEEL.react[feel.react],
      }
    : { ...(FROM_TYPE[survey.type] ?? { shine: 0, thirst: 0, quick: 0 }) };

  const said = (...names: string[]) => names.some((name) => (survey.concerns as string[]).includes(name));
  // Without the feel answers a concern is the only thing said about that axis, so it counts
  // double: oily skin that marked "dehydrated" used to come out as a type that never is.
  const weight = feel ? 1 : 2;
  if (said("유분")) base.shine += 10 * weight;
  if (said("건조", "수분부족")) base.thirst += 14 * weight;
  if (said("민감", "붉은기", "트러블")) base.quick += 12 * weight;

  const fromCamera: Axis[] = [];
  if (shouldApplyScan(scan)) {
    // Smaller than one answer on purpose: one photo under one light nudges a type that
    // sat near the line, and does not overrule what someone knows about their own skin.
    base.shine += [-10, 2, 14][scan.oil] ?? 0;
    base.quick += [-6, 6, 12][scan.redness] ?? 0;
    fromCamera.push("shine", "quick");
  }

  // What they said outright outranks every nudge above: "already shiny" with a matte T-zone
  // at 3 p.m. used to come out as a type that "stays matte into the afternoon".
  if (feel) {
    if (feel.noon >= 2 || feel.bare === 3) base.shine = Math.max(base.shine, 1);
    if (feel.bare >= 2 && feel.noon !== 3) base.thirst = Math.min(base.thirst, 0);
  }

  const scores = { shine: clamp(50 + base.shine), thirst: clamp(50 + base.thirst), quick: clamp(50 + base.quick) };
  return { key: textureFromAxes({ shine: scores.shine > 50, thirst: scores.thirst > 50, quick: scores.quick > 50 }), scores, fromCamera };
}
