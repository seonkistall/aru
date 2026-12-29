import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FEATURE_NAMES, FEATURE_VERSION } from "@/lib/scan-model/features";
import { answerErrors, byTone, changeErrors, compare, decide, spearman } from "../ml/scan-model/evaluate.mjs";
import { PEOPLE_NEEDED, readLabels } from "../ml/scan-model/labels.mjs";
import { random } from "../ml/scan-model/random.mjs";
import { chooseRecipe, FIRST_RECIPE, lessons, train } from "../ml/scan-model/train.mjs";
import { runScanModel } from "@/lib/scan-model/model";

/** The rules that decide whether a new model takes over (ml/scan-model/loop.mjs). */
let folder = "";
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true });
  folder = "";
});

const inputs = (v = 0.1) => ({ version: FEATURE_VERSION, row: FEATURE_NAMES.map(() => v) });
const HOUR = 60 * 60 * 1000;
let answers = 0;
const CLEAR = { cheekL: 150, tzoneSpecular: 0.05, cheekClipped: 0, cheekSamples: 1134, tzoneSamples: 1053 };
const label = (participantId: string | undefined, meta: object = {}, labels: object = { oil: 1, redness: 0, pores: 2 }, features: object = CLEAR) => ({
  id: `label-${(answers += 1)}`,
  ts: answers * 24 * HOUR,
  features,
  labels,
  meta: { labelMode: "blind", participantId, sessionId: `session-${answers}`, scanInputs: inputs(), ...meta },
});
function exported(rows: object[]) {
  folder = mkdtempSync(join(tmpdir(), "aru-labels-"));
  const file = join(folder, "gyeol-labels.jsonl");
  writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n"));
  return readLabels([file]);
}
const people = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i + 1).padStart(3, "0")}`);

describe("a challenger takes over", () => {
  const dice = random(3);
  const now = Array.from({ length: 200 }, () => 0.2 + dice.normal() * 0.05);

  it("only when it is better by more than the choice of people explains", () => {
    expect(compare(now, now.map((v) => v - 0.02 + dice.normal() * 0.05)).better).toBe(true);
    expect(compare(now, now).better).toBe(false);
    expect(compare(now, now.map((v) => v + 0.02)).better).toBe(false);
  });

  it("rarely by luck: an equal model passes about one round in forty", () => {
    let passed = 0;
    for (let i = 0; i < 400; i += 1) passed += compare(now, now.map((v) => v + dice.normal() * 0.05), i + 1).better ? 1 : 0;
    expect(passed / 400).toBeLessThan(0.05);
  });
});

describe("who wins", () => {
  const better = { gain: 0.01, low: 0.005, high: 0.015, better: true };
  const same = { gain: 0, low: -0.005, high: 0.005, better: false };
  const worse = { gain: -0.01, low: -0.015, high: -0.005, better: false };
  const errors = (oil: number, redness = 0.05) => ({ oil: { error: oil }, redness: { error: redness }, texture: { error: 0.09 } });
  const quiet = { oil: 0, redness: 0.02, texture: 0.05 };
  const tones = { light: better, middle: same, dark: same };
  const round = (over: object) => ({ drawn: better, alike: better, real: null, tones, bare: same, falseAlarm: quiet, next: errors(0.12), now: errors(0.14), ...over });

  it("real people outrank drawn ones, both ways", () => {
    expect(decide(round({ drawn: worse, real: better, next: errors(0.12, 0.08) }), []).kept).toBe(true);
    expect(decide(round({ real: worse }), []).kept).toBe(false);
    expect(decide(round({ real: same }), []).kept).toBe(true);
    expect(decide(round({ drawn: same }), []).kept).toBe(false);
  });

  it("not when today's recipe does as well on the same faces: that is a lucky draw of faces", () => {
    expect(decide(round({ alike: same }), []).kept).toBe(false);
    // The first model has no recipe before it.
    expect(decide(round({ alike: null }), []).kept).toBe(true);
    // Real people have the last word on it.
    expect(decide(round({ alike: same, real: better }), []).kept).toBe(true);
  });

  it("not when one skin tone pays for it", () => {
    expect(decide(round({ tones: { ...tones, dark: worse } }), []).why).toBe("worse for dark skin");
    // Learning what hair or a beard looks like must not be paid for by faces without any.
    expect(decide(round({ bare: worse }), []).why).toBe("worse on bare faces");
  });

  it("never when it tells people their skin changed and it did not, whoever it is better for", () => {
    const loud = { ...quiet, redness: 0.06 };
    expect(decide(round({ falseAlarm: loud }), []).kept).toBe(false);
    expect(decide(round({ falseAlarm: loud, real: better }), []).kept).toBe(false);
  });

  it("a gain on one axis does not pay for a loss on another, nor a little of it every round", () => {
    expect(decide(round({ next: errors(0.12, 0.06) }), []).kept).toBe(false);
    const small = round({ next: errors(0.12, 0.052) });
    expect(decide(small, []).kept).toBe(true);
    const earlier = { kept: true, against: "scan-1", challenger: errors(0.14, 0.052), rival: errors(0.16, 0.05) };
    expect(decide(small, [earlier]).why).toBe("redness got worse");
    expect(decide(small, [{ ...earlier, kept: false }]).kept).toBe(true);
    // Against the formula there is no earlier model to have lost anything.
    expect(decide(small, [{ ...earlier, against: "formula" }]).kept).toBe(true);
  });
});

describe("what a challenger is scored on", () => {
  const dice = random(5);
  const moved = [0.4, -0.4, 0.4];
  const skins = Array.from({ length: 60 }, () => [dice.next(), dice.next(), dice.next()]);
  const people = skins.map((skin, i) => ({ home: { i, move: 0 }, later: { i, move: 0, day: 1 }, changed: { i, move: 1, day: 2 }, moved }));
  type Picture = { i: number; move: number; day?: number };
  const strays = skins.map(() => [1, 2].map(() => moved.map(() => dice.normal() * 0.1)));
  const read = (loud: number, stray = 1) => ({ i, move, day }: Picture) => skins[i].map((v, k) => loud * (v + move * moved[k] + (day ? stray * strays[i][day - 1][k] : 0)));

  it("is not how loudly it answers", () => {
    const [now, louder] = [changeErrors(people, read(1)), changeErrors(people, read(1.2))];
    expect(compare(now, louder).better).toBe(false);
    louder.forEach((error: number, i: number) => expect(error).toBeCloseTo(now[i], 10));
  });

  it("is how far its answers stray", () => {
    expect(compare(changeErrors(people, read(1)), changeErrors(people, read(1, 0.5))).better).toBe(true);
  });

  it("counts a change called the wrong way round as wrong", () => {
    const backwards = (picture: Picture) => read(1)(picture).map((v) => -v);
    expect(compare(changeErrors(people, read(1)), changeErrors(people, backwards)).high).toBeLessThan(0);
    const rows = skins.map((y, i) => ({ person: `P${i}`, y, i, move: 0 }));
    expect(compare(answerErrors(rows, backwards), answerErrors(rows, read(1))).better).toBe(true);
  });

  it("is one number per person when people answered, however many photos each has", () => {
    const rows = skins.flatMap((y, i) => [0, 1].map(() => ({ person: `P${i % 40}`, y, i, move: 0 })));
    expect(answerErrors(rows, read(3))).toHaveLength(40);
    for (const error of answerErrors(rows, read(3))) expect(error).toBeCloseTo(0, 8);
  });
});

describe("skin tones", () => {
  it("are each held against today's model on their own people", () => {
    const people = [0.1, 0.5, 0.9].flatMap((melanin) => Array.from({ length: 30 }, () => ({ melanin })));
    const now = people.map(() => 0.1);
    const next = people.map(({ melanin }) => (melanin > 0.8 ? 0.12 : 0.08));
    const tones = byTone(people, now, next, 1);
    expect(Object.values(tones).map((row) => row.people)).toEqual([30, 30, 30]);
    expect([tones.light.better, tones.middle.better, tones.dark.high < 0]).toEqual([true, true, true]);
  });
});

describe("answers from real people", () => {
  const later = (first: { ts: number }, hours: number, row: object) => ({ ...row, ts: first.ts + hours * HOUR });

  it("count once however many exports hold them, and only the first of a visit", () => {
    const [first, again, nextDay] = [label("P001"), label("P001"), label("P001")];
    const { skipped, people: known } = exported([first, first, later(first, 1, again), later(first, 30, nextDay)]);
    expect([known, skipped.repeated, skipped.afterReading]).toEqual([1, 1, 0]);
    const seen = label("P002", { labelMode: "anchored" });
    expect(exported([seen, later(seen, 1, label("P002"))])).toMatchObject({ people: 0, skipped: { afterReading: 1 } });
  });

  it("count only when given before the reading, by a known person, with numbers that can be read", () => {
    const { people: known, skipped } = exported([
      label("P001"),
      label("P002", { labelMode: "anchored" }),
      label("P003", { labelMode: undefined }),
      label(undefined),
      label("P004", { scanInputs: undefined }),
      label("P005", { scanInputs: { version: "older", row: inputs().row } }),
      label("P006", { ungradable: true }, undefined, { ...CLEAR, cheekL: 40 }),
      label("P007", {}, { oil: 1, redness: 0 }),
      label("P008", { scanInputs: { version: FEATURE_VERSION, row: inputs().row.slice(1) } }),
    ]);
    expect(known).toBe(2);
    expect(skipped).toEqual({ repeated: 0, noPerson: 1, partner: 0, afterReading: 2, noAnswer: 1, noPhoto: 3 });
  });

  it("never teach when they come from a partner's study, which asks for that permission separately", () => {
    const { people: known, teach, check, skipped } = exported(Array.from({ length: 40 }, (_, i) => label(`P${101 + i}`)));
    expect([known, teach.length, check.length, skipped.partner]).toEqual([0, 0, 0, 40]);
  });

  it("go with the visit's next photo when the first was too poor to read", () => {
    const poor = label("P001", { ungradable: true, retakeRecommended: true, scanInputs: inputs(9) }, { oil: 2, redness: 0, pores: 0 }, { ...CLEAR, cheekL: 40 });
    const retake = later(poor, 0.1, label("P001", { labelMode: "anchored", scanInputs: inputs(0.3) }, { oil: 0, redness: 0, pores: 0 }));
    const { teach, check } = exported([poor, retake, ...people(PEOPLE_NEEDED + 1).slice(1).map((id) => label(id))]);
    const own = [...teach, ...check].filter((row) => row.person === "P001");
    expect(own).toHaveLength(1);
    expect([own[0].x[0], own[0].y[0]]).toEqual([0.3, 2.5 / 3]);
  });

  it(`neither teach nor judge below ${PEOPLE_NEEDED} people`, () => {
    const few = exported(people(PEOPLE_NEEDED - 1).map((id) => label(id)));
    expect([few.people, few.teach.length, few.check.length]).toEqual([PEOPLE_NEEDED - 1, 0, 0]);
  });

  it("never put one person on both sides, and keep each on the same side next time", () => {
    const rows = people(60).flatMap((id) => [label(id), label(id)]);
    const first = exported(rows);
    const teach = new Set(first.teach.map((row) => row.person));
    const check = new Set(first.check.map((row) => row.person));
    expect(teach.size + check.size).toBe(60);
    expect([...teach].filter((id) => check.has(id))).toEqual([]);
    expect(Math.min(teach.size, check.size)).toBeGreaterThan(15);
    rmSync(folder, { recursive: true });
    const more = exported(people(90).map((id) => label(id)));
    for (const row of more.check) expect(teach.has(row.person)).toBe(false);
    for (const row of more.teach) expect(check.has(row.person)).toBe(false);
  });

  it("stand for the middle of their third of the scale", () => {
    const { teach } = exported(people(PEOPLE_NEEDED).map((id) => label(id)));
    expect(teach[0].y.map((v: number) => Number(v.toFixed(3)))).toEqual([0.5, 0.167, 0.833]);
  });
});

describe("the trainer", () => {
  const dice = random(9);
  const rows = Array.from({ length: 400 }, () => {
    const x = FEATURE_NAMES.map(() => dice.normal());
    return { x, y: [0.5 + 0.2 * x[0], 0.5 + 0.2 * x[1], 0.5 + 0.2 * x[2]].map((v) => Math.min(1, Math.max(0, v))) };
  });
  const agreement = (model: ReturnType<typeof train>) => {
    const values = rows.map((row) => Object.values(runScanModel(model as never, row.x).value));
    return [0, 1, 2].map((k) => spearman(values.map((v) => v[k]), rows.map((row) => row.y[k])));
  };

  it("learns, and gives the same weights every time it is run", () => {
    const model = train(rows);
    for (const value of agreement(model)) expect(value).toBeGreaterThan(0.95);
    expect(train(rows)).toEqual(model);
  });

  it("learns from rows that answer only some of the questions", () => {
    const partial = rows.map((row, i) => ({ ...row, y: i % 2 ? [row.y[0], null, row.y[2]] : row.y }));
    for (const value of agreement(train(partial))) expect(value).toBeGreaterThan(0.9);
  });

  it("learns the change and not the person, when told what changed between two days", () => {
    // Input 0 moves with the skin. Input 1 also says who it is, which one picture cannot tell apart.
    const pairs = Array.from({ length: 300 }, () => {
      const [skin, step, who] = [dice.next(), dice.range(-0.4, 0.4), dice.normal()];
      const day = (value: number) => ({ x: FEATURE_NAMES.map((_, i) => (i === 0 ? value + who * 0.3 + dice.normal() * 0.02 : i === 1 ? who * 0.7 + dice.normal() * 0.6 : dice.normal())), y: [value, value, value] });
      return [day(skin), day(skin + step)];
    });
    const missed = (recipe: typeof FIRST_RECIPE) => {
      const model = train(lessons(pairs, recipe), recipe);
      return pairs.reduce((sum, [a, b]) => sum + Math.abs(runScanModel(model as never, b.x).value.oil - runScanModel(model as never, a.x).value.oil - (b.y[0] - a.y[0])), 0) / pairs.length;
    };
    expect(missed({ ...FIRST_RECIPE, changes: 16 })).toBeLessThan(missed(FIRST_RECIPE) / 2);
    const { recipe, tried } = chooseRecipe(pairs);
    expect(recipe.changes).toBeGreaterThan(0);
    expect(Math.min(...tried.map((row: { error: number }) => row.error))).toBe(tried.find((row: { ridge: number; changes: number }) => row.ridge === recipe.ridge && row.changes === recipe.changes)!.error);
  });

  it("can be held to the inputs an earlier model read, for the control", () => {
    const model = train(rows, { ...FIRST_RECIPE, inputs: 5 });
    expect([model.mean.length, model.weights.oil.length]).toEqual([5, 5]);
    expect(agreement(model)[0]).toBeGreaterThan(0.95);
  });

  it("listens to an answer as much as its weight says", () => {
    const more = rows.map((row) => ({ ...row, y: row.y.map((v) => v + 0.1), weight: 9 }));
    const start = (model: ReturnType<typeof train>) => model.start.oil;
    expect(start(train([...rows, ...more]))).toBeCloseTo(start(train(rows)) + 0.09, 3);
  });
});
