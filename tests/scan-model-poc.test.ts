import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FEATURE_NAMES, FEATURE_VERSION } from "@/lib/scan-model/features";
import { isPilotParticipantId } from "@/lib/pilot";
import { photosOfVisit } from "@/lib/scan-model/usable";
import type { LabeledSample } from "@/lib/labels";
import { joinVisits, measuredAnswers, missing, readMeasurements, readPhotos, readPlan } from "../ml/scan-model/instruments.mjs";
import { PEOPLE_NEEDED } from "../ml/scan-model/labels.mjs";
import { random } from "../ml/scan-model/random.mjs";
import { agreement, assess, peopleNeeded, repeatability } from "../ml/scan-model/validity.mjs";

/** What a partner is told about the model has to be right before anyone is measured. */
const HEAD = "participant_id,visit,measured_at,age_band,oil,redness,texture,may_train";
const TEN = "2027-01-15T10:00:00+09:00";
const HOUR = 60 * 60 * 1000;
let folder = "";
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true });
  folder = "";
});
const photosOf = (rows: object[]) => {
  folder = mkdtempSync(join(tmpdir(), "aru-poc-"));
  const file = join(folder, "gyeol-labels.jsonl");
  writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n"));
  return readPhotos([file, file]);
};
const CLEAR = { cheekL: 150, tzoneSpecular: 0.05, cheekClipped: 0, cheekSamples: 1134, tzoneSamples: 1053 };
const DARK = { cheekL: 40 };
const photo = (participantId: string, ts: number, meta: object = {}, features: object = {}) => ({ id: `${participantId}-${ts}`, ts, features: { shine: 0.1, relRedness: 0.02, cov: 0.1, toneIta: 35, ...CLEAR, ...features }, meta: { participantId, scanInputs: { version: FEATURE_VERSION, row: FEATURE_NAMES.map(() => 0.1) }, ...meta } });

describe("the partner's file", () => {
  it("is the template in docs/poc, and its people are ones the app can register", () => {
    const rows = readMeasurements(readFileSync("docs/poc/instrument-template.csv", "utf8"));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(isPilotParticipantId(row.person), row.person).toBe(true);
  });

  it("stops at a line that cannot be trusted, and says which", () => {
    const line = (over: Record<string, string>) => `${HEAD}\n${Object.values({ id: "P101", visit: "1", at: TEN, age: "30s", oil: "1", redness: "2", texture: "3", train: "no", ...over }).join(",")}`;
    expect(readMeasurements(line({ redness: "" }))[0].measured).toEqual([1, null, 3]);
    expect(readMeasurements(line({ age: "" }))[0].age).toBeNull();
    for (const wrong of [{ id: "Kim" }, { at: "2027-01-15 10:00" }, { age: "34" }, { oil: "high" }, { train: "" }] as Record<string, string>[]) expect(() => readMeasurements(line(wrong)), JSON.stringify(wrong)).toThrow(/line 2/);
    expect(() => readMeasurements(`${line({})}\n${line({}).split("\n")[1]}`)).toThrow(/line 3/);
    expect(() => readMeasurements(HEAD.replace(",may_train", ""))).toThrow(/may_train/);
  });

  it("stands beside the photos of the same person and visit only, each once", () => {
    const at = Date.parse(TEN);
    const photos = photosOf([photo("P101", at + HOUR), photo("P101", at + 3 * HOUR), photo("P102", at), photo("P101", at - HOUR, { retakeRecommended: true }, DARK)]);
    const [visit] = joinVisits(readMeasurements(`${HEAD}\nP101,1,${TEN},,1,2,3,no`), photos);
    expect(visit.photos.map((row: { ts: number; x: number[] | null }) => [row.ts - at, Boolean(row.x)])).toEqual([[-HOUR, false], [HOUR, true]]);
  });
});

describe("a photo in a study", () => {
  const at = Date.parse(TEN);
  const AGREED = { consentEventIds: { learningCrop: "yes" } };

  it("counts when only the shine of the skin asked for another one, or the oiliest people go missing", () => {
    const [shiny, dark, silent] = photosOf([
      photo("P101", at, { ...AGREED, retakeRecommended: true }, { tzoneSpecular: 0.4 }),
      photo("P102", at, { ...AGREED, retakeRecommended: true }, DARK),
      photo("P103", at, { scanInputs: undefined }),
    ]);
    expect([shiny.x !== null, shiny.why]).toEqual([true, null]);
    expect([dark.x, dark.why]).toEqual([null, "capture"]);
    expect([silent.x, silent.why]).toEqual([null, "consent"]);
  });

  it("does not count when the row says nothing about how it was taken", () => {
    expect(photosOf([{ ...photo("P101", at), features: { shine: 0.1 } }])[0].x).toBeNull();
  });

  it("is counted on /pilot as the report will count it, for the visit still going on", () => {
    const samples = [photo("P101", at - HOUR), photo("P101", at, {}, DARK), photo("P102", at - 13 * HOUR), photo("P103", at + HOUR)] as unknown as LabeledSample[];
    expect([...photosOfVisit(samples, at)]).toEqual([["P101", { taken: 2, usable: 1 }]]);
  });

  it("that is missing is named, with what to do about it", () => {
    const photos = photosOf([
      photo("P101", at), photo("P101", at + 60_000), photo("P102", at), photo("P103", at, {}, DARK), photo("P103", at + 60_000, AGREED, DARK),
      photo("P104", at, { scanInputs: undefined }), photo("P109", at),
    ]);
    const visits = joinVisits(readMeasurements([HEAD, ...["P101", "P102", "P103", "P104", "P105"].map((id) => `${id},1,${TEN},,1,2,3,no`)].join("\n")), photos);
    const said = missing(visits, photos);
    expect(said).toHaveLength(5);
    expect(said.find((line) => line.startsWith("P101"))).toBeUndefined();
    for (const [id, word] of [["P102", "한 장뿐"], ["P103", "촬영 조건"], ["P104", "동의"], ["P105", "사진이 없음"], ["P109", "잰 값이 없음"]]) expect(said.find((line) => line.startsWith(id)), id).toContain(word);
  });
});

describe("the plan", () => {
  it("stops without a pass mark, which would otherwise let anything through", () => {
    const text = readFileSync("docs/poc/plan.example.json", "utf8");
    const plan = readPlan(text);
    expect(() => readPlan(JSON.stringify({ ...plan, passMarks: { ...plan.passMarks, people: undefined } }))).toThrow(/passMarks.people/);
    expect(() => readPlan(JSON.stringify({ ...plan, instruments: {} }))).toThrow(/instruments.oil/);
  });
});

describe("measurements as lessons", () => {
  const study = (people: number, train: string) => {
    const at = Date.parse(TEN);
    const ids = Array.from({ length: people }, (_, i) => `P${101 + i}`);
    return joinVisits(readMeasurements([HEAD, ...ids.map((id, i) => `${id},1,${TEN},,${i * 10},${i},5,${train}`)].join("\n")), photosOf(ids.map((id) => photo(id, at))));
  };

  it("never come from people whose agreement does not cover it, nor from too few", () => {
    expect(measuredAnswers(study(40, "no"))).toEqual({ people: 0, teach: [], check: [] });
    expect(measuredAnswers(study(PEOPLE_NEEDED - 1, "yes")).teach).toEqual([]);
  });

  it("are places among the people measured, whatever the unit, and nobody is on both sides", () => {
    const { teach, check } = measuredAnswers(study(40, "yes"));
    expect(teach.length + check.length).toBe(40);
    const all = [...teach, ...check].sort((a, b) => a.person.localeCompare(b.person));
    expect(all[0].y[0]).toBeCloseTo(0.0125, 6);
    expect(all[39].y[0]).toBeCloseTo(0.9875, 6);
    // Everyone measured the same says nothing: the middle.
    expect(all[7].y[2]).toBeCloseTo(0.5, 6);
  });
});

describe("the arithmetic of the report", () => {
  it("gives the published ICC(1,1) for Shrout and Fleiss's example", () => {
    expect(repeatability([[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]])!.icc).toBeCloseTo(0.17, 2);
  });

  it("asks for more people the weaker the agreement, and never promises the impossible", () => {
    expect(peopleNeeded(0.8, 0.3)!).toBeLessThan(peopleNeeded(0.5, 0.3)!);
    expect(peopleNeeded(0.3, 0.3)).toBeNull();
  });

  it("has a range that holds the truth and not zero for a real agreement", () => {
    const dice = random(4);
    const points = Array.from({ length: 80 }, () => {
      const skin = dice.normal();
      return [skin + dice.normal() * 0.5, skin + dice.normal() * 0.5];
    });
    const { range } = agreement(points, 1);
    expect(range![0]).toBeGreaterThan(0.5);
    expect(range![1]).toBeLessThan(0.95);
  });
});

describe("the verdict", () => {
  const rules = { people: 30, repeat: 0.75, agree: 0.3, follow: 0.2 };
  const dice = random(6);
  const visits = (people: number, noise: number) => Array.from({ length: people }, (_, i) => {
    const skin = [0, 1, 2].map(() => dice.next());
    return [0, 1].map((visit) => {
      const now = skin.map((v) => v + visit * (dice.next() - 0.5));
      const taken = () => ({ x: now.map((v) => v + dice.normal() * noise), formula: { index: [dice.next(), dice.next(), dice.next()] }, ita: 35 });
      return { person: `P${101 + i}`, visit: String(visit), age: i % 4 ? "30s" : "60plus", measured: now.map((v) => v * 50), photos: [taken(), taken()] };
    });
  }).flat();
  const read = (photo: { x: number[] | null }) => photo.x;
  const formula = (photo: { formula: { index: number[] } }) => photo.formula.index;

  it("passes a reader that follows the instrument and fails one that does not", () => {
    expect(Object.values(assess(visits(40, 0.05), read, formula, rules).axes.oil.verdict)).toEqual(["pass", "pass", "pass", "pass"]);
    expect(Object.values(assess(visits(40, 3), read, formula, rules).axes.oil.verdict)).not.toContain("pass");
  });

  it("is withheld below the number of people the plan asks for, however good it looks", () => {
    expect(assess(visits(20, 0.05), read, formula, rules).axes.oil.verdict).toEqual({ repeat: "pass", agree: "too few", follow: "too few", beats: "too few" });
  });

  it("does not call a skin tone or an age with too few people evaluated", () => {
    const { tone, age } = assess(visits(40, 0.05), read, formula, rules).axes.redness;
    expect(tone.intermediate.rho).toBeGreaterThan(0.8);
    expect(tone.brown_dark).toEqual({ people: 0, rho: null, range: null });
    expect(age["30s"].rho).toBeGreaterThan(0.8);
    expect(age["60plus"]).toEqual({ people: 10, rho: null, range: null });
  });
});
