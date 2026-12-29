/**
 * What a clinic or a cosmetics lab measured, joined to the photos taken at the same visit.
 *
 * The partner fills in one CSV line per person and visit (docs/poc/instrument-template.csv);
 * the photos come from ARU's own label export, which carries the numbers read from each photo
 * and never the photo. A number stands beside a photo only when the same participant took it
 * within WINDOW_MS of the measurement.
 */
import { readFileSync } from "node:fs";
import { MODEL_AXES } from "../../lib/scan-model/model.ts";
import { AGE_BANDS } from "../../lib/tone-bands.ts";
import { checks, PEOPLE_NEEDED } from "./labels.mjs";

const { usable } = await import("../../lib/scan-model/usable.ts");

const WINDOW_MS = 2 * 60 * 60 * 1000;
const COLUMNS = ["participant_id", "visit", "measured_at", "age_band", ...MODEL_AXES, "may_train"];

/** Splits one CSV line. Quoted cells may hold commas and doubled quotes. */
function cells(line) {
  const out = [];
  for (const [, quoted, plain] of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push((quoted?.replaceAll('""', '"') ?? plain).trim());
  return out;
}

/** The partner's file, checked line by line: a mistyped date or id stops the run and says where. */
export function readMeasurements(text) {
  const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  const names = cells(head ?? "");
  const missing = COLUMNS.filter((name) => !names.includes(name));
  if (missing.length) throw new Error(`The measurement file has no column ${missing.join(", ")}`);
  const seen = new Set();
  return lines.map((line, i) => {
    const row = Object.fromEntries(cells(line).map((value, k) => [names[k], value]));
    const fail = (why) => new Error(`Measurement line ${i + 2}: ${why}`);
    if (!/^P\d{3}$/.test(row.participant_id)) throw fail(`participant_id "${row.participant_id}" is not like P001`);
    // Without an offset the same text is another moment on another computer.
    if (!/T.*(Z|[+-]\d\d:\d\d)$/.test(row.measured_at) || Number.isNaN(Date.parse(row.measured_at))) throw fail(`measured_at "${row.measured_at}" is not like 2027-01-15T10:30:00+09:00`);
    if (row.age_band && !AGE_BANDS.includes(row.age_band)) throw fail(`age_band "${row.age_band}" is not one of ${AGE_BANDS.join(", ")}, or empty`);
    if (!["yes", "no"].includes(row.may_train)) throw fail('may_train must be "yes" or "no"');
    const key = `${row.participant_id} ${row.visit}`;
    if (!row.visit || seen.has(key)) throw fail(`visit "${row.visit}" is empty or given twice for ${row.participant_id}`);
    seen.add(key);
    const measured = MODEL_AXES.map((axis) => {
      if (row[axis] === "") return null;
      const value = Number(row[axis]);
      if (!Number.isFinite(value)) throw fail(`${axis} "${row[axis]}" is not a number`);
      return value;
    });
    return { person: row.participant_id, visit: row.visit, at: Date.parse(row.measured_at), age: row.age_band || null, measured, mayTrain: row.may_train === "yes" };
  });
}

/** Photos of an export, each once. One the model cannot use has no numbers and says why: nobody
 *  agreed to keep them, or the light or the distance was wrong. */
export function readPhotos(files) {
  const rows = files.flatMap((file) => readFileSync(file, "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)));
  const byId = new Map(rows.filter((row) => row.meta?.participantId).map((row) => [row.id ?? `${row.meta.participantId} ${row.ts}`, row]));
  return [...byId.values()].sort((a, b) => a.ts - b.ts).map(({ ts, features, meta }) => {
    const x = usable({ features, meta }) ? meta.scanInputs.row : null;
    const why = x ? null : meta.consentEventIds?.learningCrop ? "capture" : "consent";
    return { person: meta.participantId, ts, x, why, formula: { index: [features?.shine, features?.relRedness, features?.cov] }, ita: features?.toneIta ?? null };
  });
}

/** The plan both sides agreed on. A mark that is missing would let anything pass, so it stops here. */
export function readPlan(text) {
  const plan = JSON.parse(text);
  for (const mark of ["people", "repeat", "agree", "follow"]) if (!Number.isFinite(plan.passMarks?.[mark])) throw new Error(`The plan has no number for passMarks.${mark}`);
  for (const axis of MODEL_AXES) for (const word of ["name", "unit"]) if (!plan.instruments?.[axis]?.[word]) throw new Error(`The plan has no instruments.${axis}.${word}`);
  return plan;
}

/** One entry per measured visit with the photos taken around it, oldest first. */
export function joinVisits(measurements, photos) {
  return [...measurements].sort((a, b) => a.at - b.at).map((visit) => ({ ...visit, photos: photos.filter((photo) => photo.person === visit.person && Math.abs(photo.ts - visit.at) <= WINDOW_MS) }));
}

/**
 * What a partner can still put right, in words: visits without a photo that counts, first visits
 * with fewer than two, and photos that stand beside no measurement, which is what a mistyped time
 * or number looks like.
 */
export function missing(visits, photos) {
  const named = ({ person, visit }) => `${person} 방문 ${visit}`;
  const why = (visit) => (!visit.photos.length ? "앞뒤 2시간 안에 찍은 사진이 없음" : visit.photos.every((photo) => photo.why === "consent") ? "연구용 저장에 동의하지 않은 사진뿐임" : "촬영 조건이 맞는 사진이 없음");
  const firsts = new Set([...Map.groupBy(visits, (visit) => visit.person).values()].map(([first]) => first));
  const matched = new Set(visits.flatMap((visit) => visit.photos));
  return [
    ...visits.flatMap((visit) => {
      const count = visit.photos.filter((photo) => photo.x).length;
      if (!count) return [`${named(visit)}: ${why(visit)}`];
      return firsts.has(visit) && count < 2 ? [`${named(visit)}: 쓸 수 있는 사진이 한 장뿐이라 반복 일치를 잴 수 없음`] : [];
    }),
    ...photos.filter((photo) => !matched.has(photo)).map((photo) => `${photo.person}, ${new Date(photo.ts).toISOString()}에 찍은 사진: 앞뒤 2시간 안에 잰 값이 없음`),
  ];
}

/** Each value's place among the others, 0 to 1: instruments have units, the model's scale has none. */
function places(values) {
  const known = values.filter((v) => v !== null).sort((a, b) => a - b);
  return values.map((v) => (v === null ? null : (known.indexOf(v) + known.lastIndexOf(v) + 1) / 2 / known.length));
}

/**
 * Measured visits as rows the loop can teach and judge with. Only people whose agreement
 * covers training, only from PEOPLE_NEEDED of them up, and each person on one side for good.
 */
export function measuredAnswers(visits) {
  const usable = visits.filter((visit) => visit.mayTrain && visit.photos.some((photo) => photo.x) && visit.measured.some((v) => v !== null));
  const people = new Set(usable.map((visit) => visit.person)).size;
  if (people < PEOPLE_NEEDED) return { people, teach: [], check: [] };
  const scaled = MODEL_AXES.map((_, k) => places(usable.map((visit) => visit.measured[k])));
  const rows = usable.map((visit, i) => ({ person: visit.person, x: visit.photos.find((photo) => photo.x).x, y: scaled.map((axis) => axis[i]) }));
  return { people, teach: rows.filter((row) => !checks(row.person)), check: rows.filter((row) => checks(row.person)) };
}
