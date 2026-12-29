import { describe, expect, it } from "vitest";
import { keptLights, PLACE_HINT_TEXT, placeHint, turnedHead } from "@/app/scan/place-hint";
import { analyzeSkin, canCompare } from "@/lib/skin";
import { FEATURE_VERSION, scanFeatures } from "@/lib/scan-model/features";
import { AR } from "@/lib/i18n/ar";
import { EN } from "@/lib/i18n/en";
import { JA } from "@/lib/i18n/ja";
import { ZH } from "@/lib/i18n/zh";
import { loadMesh, randomScene, renderScene } from "../ml/scan-model/render.mjs";

/** What the camera says before the shutter has to agree with what the comparison does after it. */
const mesh = loadMesh();
type Scene = ReturnType<typeof randomScene>;
const lamp = (az: number, color = [1, 1, 1]) => [{ az, el: 10, power: 1, color, size: 0.7 }];
const PLAIN = { oil: 0.3, fringe: null, sides: null, stubble: 0, spots: [], freckles: 0, blush: 0, shadow: null, melanin: 0.35, shape: [1, 1, 1], yaw: 0, pitch: 0, roll: 0, blur: 0.4, noise: 2, sharpen: 0.2, vignette: 0.05, faceHeight: 0.65, lights: lamp(0) };
const taken = (over: object = {}, size = 480) => renderScene(mesh, { ...randomScene(5, "taught"), ...PLAIN, ...over, width: size, height: (size * 4) / 3 } as Scene);
const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const keep = (frame: ReturnType<typeof taken>, ts = NOW - 7 * DAY) => ({ ts, version: FEATURE_VERSION, row: scanFeatures(frame, frame.landmarks)! });
const hint = (frame: ReturnType<typeof taken>, log: ReturnType<typeof keep>[], scale = 1) => placeHint(frame, frame.landmarks, keptLights(log, NOW), scale);

describe("the hint before the shutter", () => {
  const usual = keep(taken());

  it("says nothing in the usual place, on a first visit, or for photos too old to be compared", () => {
    expect(hint(taken(), [usual])).toBeNull();
    expect(hint(taken({ lights: lamp(60) }), [])).toBeNull();
    expect(hint(taken({ lights: lamp(60) }), [{ ...usual, ts: NOW - 91 * DAY }])).toBeNull();
  });

  it("asks for the distance of the earlier photo, whichever way it is off", () => {
    expect(hint(taken({ faceHeight: 0.45 }), [usual])).toBe("nearer");
    expect(hint(taken({ faceHeight: 0.85 }), [keep(taken({ faceHeight: 0.6 }))])).toBe("farther");
  });

  it("reads the distance off a smaller copy of the picture as off the photo itself", () => {
    const large = keep(taken({}, 960));
    expect(hint(taken(), [large], 2)).toBeNull();
    expect(hint(taken(), [large], 1)).toBe("nearer");
  });

  it("names another light, unless any earlier photo was taken in it", () => {
    const elsewhere = taken({ lights: lamp(60) });
    expect(hint(elsewhere, [usual])).toBe("light");
    expect(hint(elsewhere, [usual, keep(elsewhere, NOW - 3 * DAY)])).toBeNull();
  });

  it("speaks of a turned head first, and lets a natural pose be", () => {
    expect(hint(taken({ yaw: 25 }), [usual])).toBe("turned");
    for (const yaw of [-10, 0, 10]) {
      const frame = taken({ yaw });
      expect(turnedHead(frame.landmarks, frame.width, frame.height), String(yaw)).toBe(false);
    }
  });

  it("speaks of a shining forehead when the photo would be turned down for it, and after the rest", () => {
    // One lamp, one face, only more oil: what the published reading calls glare is the skin.
    const shines = (frame: ReturnType<typeof taken>) => analyzeSkin(frame as unknown as ImageData, frame.landmarks)!.signals.some((signal) => signal.label === "반사" && !signal.ok);
    const [dry, oily] = [taken({ oil: 0.1 }), taken({ oil: 0.9 })];
    expect([shines(dry), hint(dry, [])]).toEqual([false, null]);
    expect([shines(oily), hint(oily, [])]).toEqual([true, "shine"]);
    // On skin that always shines the other hints still have to be heard.
    expect(hint(taken({ oil: 0.9, faceHeight: 0.45 }), [usual])).toBe("nearer");
  });

  it("is not asked of the own model, which can compare that photo", () => {
    const { signals } = analyzeSkin(taken({ oil: 0.9 }) as unknown as ImageData, taken({ oil: 0.9 }).landmarks)!;
    expect(canCompare(signals)).toBe(true);
    expect(canCompare(signals.map((signal) => (signal.label === "조명" ? { ...signal, ok: false } : signal)))).toBe(false);
  });

  it("survives a stored row that is broken", () => {
    expect(keptLights([{ ...usual, row: [] }], NOW)).toEqual([]);
  });

  it("is said in every language", () => {
    for (const text of Object.values(PLACE_HINT_TEXT)) for (const words of [EN, JA, ZH, AR]) expect((words as Record<string, string>)[text], text).toBeTruthy();
  });
});
