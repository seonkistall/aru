import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadScanModel, readScan, scanInputs } from "@/lib/scan-model";
import { captureLight, FEATURE_NAMES, FEATURE_VERSION, scanFeatures } from "@/lib/scan-model/features";
import { MODEL_AXES, runScanModel, type ScanModelWeights } from "@/lib/scan-model/model";
import { sameLight, type ScanMemoryEntry } from "@/lib/scan-memory";
import weights from "@/lib/scan-model/weights.json";
import { glassesFor, loadMesh, randomScene, renderScene, samePerson } from "../ml/scan-model/render.mjs";

/**
 * The scan model as it ships: the weights in the repository, run by the code the browser
 * runs, on faces drawn here. docs/scan-model.md has the measurements over many people.
 */
const model = weights as ScanModelWeights;
const mesh = loadMesh();
type Scene = ReturnType<typeof randomScene>;

const PLAIN = { fringe: null, sides: null, stubble: 0, spots: [], freckles: 0, blush: 0, shadow: null, melanin: 0.35, shape: [1, 1, 1], yaw: 0, pitch: 0, roll: 0, blur: 0.4, noise: 2, sharpen: 0.2, vignette: 0.05, haze: 0, curve: 0, contrast: 1, saturation: 1, wb: [1, 1, 1], exposure: 0.34, faceHeight: 0.66, ambient: 0.4, ambientSlope: 0, ambientColor: [1, 1, 1], width: 480, height: 640 };
const lamp = (az: number, el = 10) => [{ az, el, power: 1, color: [1, 1, 1], size: 0.7 }];
const scene = (over: object): Scene => ({ ...randomScene(5, "taught"), ...PLAIN, lights: lamp(0), oil: 0.4, redness: 0.4, texture: 0.4, ...over }) as Scene;
const photo = (over: object) => {
  const { landmarks, ...frame } = renderScene(mesh, scene(over));
  return { imageData: frame, landmarks };
};
type Photo = ReturnType<typeof photo>;
/** What the app does with a burst: boil it down to the inputs, keep those, read them. */
const readPhotos = (frames: Photo[]) => {
  const inputs = scanInputs(frames);
  return inputs ? readScan(model, { ts: 1, ...inputs }) : null;
};
const read = (over: object) => {
  const reading = readPhotos([photo(over)]);
  if (!reading) throw new Error("not read");
  return reading;
};

describe("the shipped weights", () => {
  it("fit the code that runs them", async () => {
    expect(await loadScanModel()).not.toBeNull();
    expect(model.features).toBe(FEATURE_VERSION);
    expect(model.std).toHaveLength(model.mean.length);
    expect(model.mean.length).toBeLessThanOrEqual(FEATURE_NAMES.length);
    for (const axis of MODEL_AXES) expect(model.weights[axis]).toHaveLength(model.mean.length);
    for (const part of [model.wobble.shot, model.wobble.day, model.worth]) for (const axis of MODEL_AXES) expect(part[axis]).toBeGreaterThan(0);
  });

  it("are the ones the last kept round wrote down", () => {
    const rounds = readFileSync("ml/scan-model/history.jsonl", "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const kept = rounds.filter((round) => round.kept).at(-1);
    expect(model.version).toBe(`scan-${kept.run}`);
    expect({ wobble: model.wobble, worth: model.worth }).toEqual({ wobble: kept.wobble, worth: kept.worth });
    // An input that moved would have today's model read the wrong number.
    expect(FEATURE_NAMES.slice(0, model.mean.length)).toEqual(kept.inputs);
  });
});

describe("what it reads", () => {
  it("tells most glasses from the same face without them, and rougher skin from neither", () => {
    const light = (over: object) => {
      const { imageData, landmarks } = photo(over);
      return captureLight(scanFeatures(imageData, landmarks)!);
    };
    const bare = light({});
    const seen = [1, 2, 3, 4, 5, 6, 7, 8].filter((person) => !sameLight(bare, light({ glasses: glassesFor(person) })));
    // A frame the colour of the skin draws no line. Most do.
    expect(seen.length).toBeGreaterThanOrEqual(6);
    expect(sameLight(bare, light({ texture: 0.8 }))).toBe(true);
  });

  it("follows the skin on each axis", () => {
    for (const axis of MODEL_AXES) {
      const low = read({ [axis]: 0.1 }).value[axis];
      const high = read({ [axis]: 0.9 }).value[axis];
      expect(high - low, axis).toBeGreaterThan(0.25);
    }
  });

  it("does not call a window at one side texture", () => {
    const front = read({ texture: 0.2, lights: lamp(0) });
    const side = read({ texture: 0.2, lights: lamp(55) });
    expect(Math.abs(side.value.texture - front.value.texture)).toBeLessThan(0.25);
    // And the memory would not hold these two photos against each other anyway.
    expect(sameLight(front.light, side.light)).toBe(false);
  });

  it("finds the glint on the nose wherever the lamp stands", () => {
    const inputs = (over: object) => {
      const { imageData, landmarks } = photo(over);
      const row = scanFeatures(imageData, landmarks)!;
      return (["nose.peak", "nose.white"] as const).map((name) => row[FEATURE_NAMES.indexOf(name)]);
    };
    for (const az of [-50, -25, 0, 25, 50]) {
      const [dry, oily] = [0.1, 0.9].map((oil) => inputs({ oil, lights: lamp(az) }));
      for (const k of [0, 1]) expect(oily[k] - dry[k], `lamp at ${az}`).toBeGreaterThan(0.1);
    }
  });

  it("does not call a fringe oil", () => {
    const bare = read({}).value.oil;
    for (const line of [6.5, 5.5, 4.6]) {
      const covered = read({ fringe: { line, gaps: 0 }, hair: [0.04, 0.03, 0.02] }).value.oil;
      expect(Math.abs(covered - bare), `fringe down to ${line}`).toBeLessThan(0.25);
    }
  });

  it("reads a small and a large frame of one face alike", () => {
    const small = read({ width: 480, height: 640 });
    const large = read({ width: 960, height: 1280 });
    for (const axis of MODEL_AXES) expect(Math.abs(small.value[axis] - large.value[axis]), axis).toBeLessThan(0.25);
  });

  it("stays silent on a face too small, a face cut off and a picture that is no face", () => {
    expect(readPhotos([photo({ faceHeight: 0.12 })])).toBeNull();
    const whole = photo({});
    expect(readPhotos([{ ...whole, landmarks: whole.landmarks.map((point: { x: number; y: number }) => ({ ...point, x: point.x + 0.6 })) }])).toBeNull();
    const static_ = new Uint8ClampedArray(480 * 640 * 4).map((_, i) => (i % 4 === 3 ? 255 : (Math.imul(i + 1, 2654435761) >>> 24)));
    expect(readPhotos([{ imageData: { data: static_, width: 480, height: 640 }, landmarks: whole.landmarks }])).toBeNull();
    expect(readPhotos([])).toBeNull();
  });

  it("takes the middle of a burst, so one bad frame does not decide", () => {
    const good = photo({ redness: 0.2 });
    const odd = photo({ redness: 1 });
    const alone = readPhotos([good])!.value.redness;
    expect(readPhotos([good, odd, good])!.value.redness).toBeCloseTo(alone, 6);
  });
});

describe("the inputs kept on the device and beside a label", () => {
  it("are read again by a newer model, and left alone when they are of another kind", () => {
    const entry: ScanMemoryEntry = { ts: 7, ...scanInputs([photo({})])! };
    const newer = { ...model, start: { ...model.start, redness: model.start.redness + 0.1 } };
    expect(readScan(newer, entry)!.value.redness).toBeCloseTo(readScan(model, entry)!.value.redness + 0.1, 6);
    expect(readScan(model, { ...entry, version: "scan-features-0" })).toBeNull();
    expect(readScan(model, { ...entry, row: entry.row.slice(1) })).toBeNull();
    expect(readScan(model, { ...entry, row: [...entry.row, 7] })).toEqual(readScan(model, entry));
  });

  it("are the very row the model reads, so a labelled photo can teach it later", () => {
    const frame = photo({});
    const kept = scanInputs([frame])!;
    const row = scanFeatures(frame.imageData, frame.landmarks)!;
    expect(kept.version).toBe(FEATURE_VERSION);
    expect(kept.row).toHaveLength(FEATURE_NAMES.length);
    const [a, b] = [runScanModel(model, kept.row).value, runScanModel(model, row).value];
    for (const axis of MODEL_AXES) expect(a[axis]).toBeCloseTo(b[axis], 3);
    expect(scanInputs([])).toBeUndefined();
  });

  it("belong to the person's skin and not to who they are standing beside", () => {
    const who = randomScene(11, "taught");
    const twice = [1, 2].map((k) => samePerson(who, randomScene(k, "unseen")));
    expect(twice.map((s) => [s.oil, s.redness, s.texture])).toEqual([1, 2].map(() => [who.oil, who.redness, who.texture]));
  });
});
