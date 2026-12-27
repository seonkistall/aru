import { beforeEach, describe, expect, it, vi } from "vitest";
import { byDay, compareWithUsual, getScanMemory, learnWobble, MEMORY_AXES, rememberScan, sameLight, type CaptureLight, type ScanMemoryEntry, type ScanReading, type Wobble } from "@/lib/scan-memory";
import { DEVICE_DATA_KEY } from "@/lib/device-data";

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date(2026, 0, 5, 9).getTime();
const LIGHT: CaptureLight = { shade: [0.1, 0.05, 0, -0.05, -0.1], tint: [0, 0, 0.02, -0.02, 0], warmth: -0.4, noise: -5, cell: 0.5 };
/** The same face with a window at one side: one cheek up, the other down. */
const SIDE_LIT: CaptureLight = { ...LIGHT, shade: [0.1, 0.05, 0.3, -0.35, -0.1] };
const PRIOR: Wobble = { shot: { oil: 0.02, redness: 0.02, texture: 0.02 }, day: { oil: 0.1, redness: 0.1, texture: 0.1 } };
const all = (v: number) => ({ oil: v, redness: v, texture: v });
const MODEL = { wobble: PRIOR, worth: all(0.25) };
const photo = (day: number, v: number, extra: Partial<ScanReading> = {}): ScanReading => ({ ts: T0 + day * DAY, value: all(v), light: LIGHT, ...extra });
const stored = (day: number): ScanMemoryEntry => ({ ts: T0 + day * DAY, version: "inputs-1", row: Array.from({ length: 53 }, (_, i) => Number((-1.2345 + i / 100).toFixed(4))) });

/** Deterministic noise, so a rate below is the same on every run. */
function noise(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

describe("the scan memory on the device", () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    const area = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] };
    vi.stubGlobal("window", { localStorage: area });
    vi.stubGlobal("localStorage", area);
  });

  it("keeps numbers and nothing that could be a picture", () => {
    expect(rememberScan(stored(0))).toBe(true);
    const raw = store[DEVICE_DATA_KEY.scanMemory];
    expect(raw).not.toMatch(/data:|base64|image/);
    expect(raw.length).toBeLessThan(600);
    expect(getScanMemory()).toEqual([stored(0)]);
  });

  it("reads past anything malformed in the store", () => {
    store[DEVICE_DATA_KEY.scanMemory] = JSON.stringify([null, 3, { ts: 1 }, stored(1), { ...stored(2), row: [] }, { ...stored(3), row: [1, null] }, { ...stored(4), version: 1 }]);
    expect(getScanMemory()).toHaveLength(1);
    for (const bad of ["{", "null", '{"a":1}', '"x"']) {
      store[DEVICE_DATA_KEY.scanMemory] = bad;
      expect(getScanMemory()).toEqual([]);
    }
  });

  it("holds the newest 200", () => {
    store[DEVICE_DATA_KEY.scanMemory] = JSON.stringify(Array.from({ length: 200 }, (_, i) => stored(i)));
    rememberScan(stored(500));
    const kept = getScanMemory();
    expect(kept).toHaveLength(200);
    expect(kept.at(-1)!.ts).toBe(T0 + 500 * DAY);
  });
});

describe("what counts as one day, and as the same light", () => {
  it("takes every photo of a day as one look at the skin", () => {
    const log = [photo(0, 0.4), photo(0.01, 0.4), photo(0.2, 0.4), photo(1, 0.4)];
    expect(byDay(log).map((photos) => photos.length)).toEqual([3, 1]);
  });

  it("does not split a day at midnight", () => {
    const late = 15 / 24;
    expect(byDay([photo(0, 0.4), photo(late - 0.002, 0.4), photo(late + 0.002, 0.4)])).toHaveLength(1);
  });

  it("takes any one difference of place as another place, and small ones as none", () => {
    expect(sameLight(LIGHT, LIGHT)).toBe(true);
    expect(sameLight(LIGHT, SIDE_LIT)).toBe(false);
    for (const [near, far] of [
      [{ warmth: -0.45 }, { warmth: -0.7 }],
      [{ noise: -5.2 }, { noise: -4 }],
      [{ cell: 0.6 }, { cell: 1 }],
      [{ tint: [0.02, 0, 0, 0, 0] }, { tint: [0.15, 0, 0, 0, -0.15] }],
    ]) {
      expect(sameLight(LIGHT, { ...LIGHT, ...near }), JSON.stringify(near)).toBe(true);
      expect(sameLight(LIGHT, { ...LIGHT, ...far }), JSON.stringify(far)).toBe(false);
    }
  });
});

describe("glasses in one photo and not in the other", () => {
  const bare = { ...LIGHT, lines: [-3.1, -3.0] };

  it("are not compared, and a photo kept before the lines were measured still is", () => {
    expect(sameLight(bare, { ...LIGHT, lines: [-1.2, -1.4] })).toBe(false);
    expect(sameLight(bare, { ...LIGHT, lines: [-2.6, -3.3] })).toBe(true);
    expect(sameLight(bare, LIGHT)).toBe(true);
    expect(sameLight({ ...LIGHT, lines: [undefined, undefined] as unknown as number[] }, bare)).toBe(true);
  });
});

/** The verdict on one axis, for a log that must be comparable. */
function told(log: ScanReading[], model = MODEL) {
  const result = compareWithUsual(log, model);
  if (result.state !== "compared") throw new Error(`not compared: ${result.state}`);
  return result.axes;
}

describe("today against the usual", () => {
  it("says nothing on the first day, however many photos it holds", () => {
    expect(compareWithUsual([], MODEL)).toEqual({ state: "first" });
    expect(compareWithUsual([photo(0, 0.5)], MODEL)).toEqual({ state: "first" });
    expect(compareWithUsual([photo(0, 0.5), photo(0.01, 0.9), photo(0.2, 0.9)], MODEL)).toEqual({ state: "first" });
  });

  it("starts over after three months away, and does not blame the light for it", () => {
    expect(compareWithUsual([photo(0, 0.5), photo(91, 0.5)], MODEL)).toEqual({ state: "first" });
    expect(compareWithUsual([photo(0, 0.5), photo(89, 0.5)], MODEL).state).toBe("compared");
  });

  it("refuses when every earlier photo was in other light", () => {
    const other = { light: SIDE_LIT };
    expect(compareWithUsual([photo(0, 0.2, other), photo(7, 0.9)], MODEL)).toEqual({ state: "light" });
  });

  it("says which photos it compared with, counting only the ones in this light", () => {
    const log = [photo(0, 0.5, { light: SIDE_LIT }), photo(7, 0.5), photo(14, 0.5), photo(21, 0.5)];
    expect(compareWithUsual(log, MODEL)).toMatchObject({ state: "compared", from: T0 + 7 * DAY, to: T0 + 14 * DAY });
    const daily = Array.from({ length: 30 }, (_, i) => photo(i, 0.5));
    expect(compareWithUsual(daily, MODEL)).toMatchObject({ from: T0, to: T0 + 5 * DAY });
  });

  it("reports a step far beyond the wobble with its direction, and a small one as unclear at first", () => {
    expect(told([photo(0, 0), photo(7, 1.5)]).oil.verdict).toBe("up");
    expect(told([photo(0, 1.5), photo(7, 0)]).oil.verdict).toBe("down");
    expect(told([photo(0, 0.5), photo(7, 0.55)]).oil.verdict).toBe("unclear");
  });

  const steady = Array.from({ length: 8 }, (_, i) => photo(i * 7, 0.5 + (i % 2) * 0.01));

  it("can say 'same' once the person's own photos have shown they wobble little", () => {
    const [early, late] = [told(steady.slice(0, 2)).redness, told(steady).redness];
    expect([early.verdict, late.verdict]).toEqual(["unclear", "same"]);
    expect(late.needed).toBeLessThan(early.needed);
  });

  it("does not say 'same' on an axis the model follows too weakly to have noticed", () => {
    const axes = told(steady, { wobble: PRIOR, worth: { oil: 0.04, redness: 0.25, texture: 0.25 } });
    expect([axes.oil.verdict, axes.redness.verdict]).toEqual(["unclear", "same"]);
  });

  it("does not say 'same' when the reading moved most of the way a real change would", () => {
    const { verdict, change } = told([...steady, photo(56, 0.72)]).redness;
    expect(change).toBeGreaterThan(0.2);
    expect(verdict).not.toBe("same");
  });

  it("notices a change that comes on slowly, and one that stays", () => {
    const wobbly = (i: number) => (i % 2 ? 0.02 : -0.02);
    const slow = Array.from({ length: 12 }, (_, i) => photo(i * 7, 0.2 + (i * 0.6) / 11 + wobbly(i)));
    const stays = Array.from({ length: 12 }, (_, i) => photo(i * 7, (i < 6 ? 0.2 : 0.7) + wobbly(i)));
    expect(told(slow).oil.verdict).toBe("up");
    expect(told(stays).oil.verdict).toBe("up");
  });

  it("lets the evening speak for itself after a morning of photos, and still averages retakes", () => {
    const weeks = Array.from({ length: 8 }, (_, i) => photo(i * 7, 0.4 + (i % 2) * 0.01));
    const morning = [56, 56.005, 56.01].map((day) => photo(day, 0.4));
    expect(told([...weeks, ...morning, photo(56.45, 1)]).redness.verdict).toBe("up");
    const retake = told([...weeks, photo(56, 0.9), photo(56.01, 0.7)]).redness;
    expect(retake.change).toBeCloseTo(0.8 - 0.405, 1);
  });

  it("learns the wobble from days about a week apart, not from one day to the next", () => {
    // Stays put for a week, then jumps: what a spell of weather does to a daily scanner.
    const spells = Array.from({ length: 42 }, (_, i) => photo(i, [0.3, 0.6, 0.35, 0.65, 0.3, 0.6][Math.floor(i / 7)]));
    const { day, steps } = learnWobble(byDay(spells), PRIOR);
    expect(steps).toBe(6);
    expect(day.oil).toBeGreaterThan(0.15);
  });

  it("widens for someone whose photos differ more than the starting value", () => {
    const random = noise(5);
    const days = byDay(Array.from({ length: 20 }, (_, i) => photo(i * 7, 0.5 + random() * 0.5)));
    expect(learnWobble(days, PRIOR).day.oil).toBeGreaterThan(PRIOR.day.oil * 3);
  });

  it("does not take one real change, or one photo of someone else, for wobble", () => {
    const plain = learnWobble(byDay(steady), PRIOR).day.oil;
    const jump = steady.map((row, i) => (i < 4 ? row : photo(i * 7, 1.3 + (i % 2) * 0.01)));
    expect(learnWobble(byDay(jump), PRIOR).day.oil).toBeLessThan(plain * 1.5);
    const guest = steady.flatMap((row, i) => (i === 3 ? [row, photo(i * 7 + 0.01, 1.6)] : [row, photo(i * 7 + 0.01, 0.5)]));
    expect(learnWobble(byDay(guest), PRIOR).shot.oil).toBeLessThan(2 * 2 * PRIOR.shot.oil);
  });

  // The rates the card stands on. Imagined people whose real wobble is half, equal to, or
  // four times the measured one, photographed on the given days.
  const rate = (days: number[], step: number, people = 1500) => {
    let said = 0;
    for (let p = 0; p < people; p += 1) {
      const random = noise(p * 97 + days.length);
      const own = PRIOR.day.oil * [0.5, 1, 4][p % 3];
      const skin = new Map<number, number[]>();
      const log = days.map((day, i) => {
        const which = Math.floor(day);
        if (!skin.has(which)) skin.set(which, [random() * own, random() * own, random() * own]);
        const value = 0.4 + (i === days.length - 1 ? step : 0);
        const [oil, redness, texture] = skin.get(which)!.map((stray) => value + stray + random() * PRIOR.shot.oil);
        return photo(day, 0, { value: { oil, redness, texture } });
      });
      const axes = told(log);
      said += MEMORY_AXES.filter((axis) => axes[axis].verdict === "up" || axes[axis].verdict === "down").length;
    }
    return said / people / MEMORY_AXES.length;
  };
  const weekly = (n: number) => Array.from({ length: n }, (_, i) => i * 7);

  it("rarely calls a change on skin that did not change, whatever the person's own wobble", () => {
    expect(rate(weekly(2), 0)).toBeLessThan(0.06);
    expect(rate(weekly(10), 0)).toBeLessThan(0.04);
  });

  it("does not take many photos on one day for many days", () => {
    expect(rate([0, 0.01, 0.1, 0.2, 0.3, 0.35, 7], 0)).toBeLessThan(0.06);
  });

  it("finds a real step of 0.5 at least 1.5 times as often after ten weeks as after two", () => {
    expect(rate(weekly(10), 0.5)).toBeGreaterThan(1.5 * rate(weekly(2), 0.5));
  });
});
