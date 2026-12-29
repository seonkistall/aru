/**
 * Real answers, from the label exports of /ops and /scan.
 *
 * Only an answer given before the person had seen a reading counts, so one per visit, and only
 * with a participant id. If that first photo was too poor to read, the answer goes with the
 * next photo of the visit that is not: the skin is the same and the answer was still blind.
 *
 * Each person is on one side for good, chosen by their id: half teach, half check. So nobody
 * who teaches a model is ever used to judge one, in this run or any later one. An export holds
 * everything still on the device, so two exports overlap; an answer found twice counts once.
 *
 * People of a partner's study (P101 and up) are left out. They agreed to be measured; whether
 * they also teach is written beside each measurement (instruments.mjs).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { FEATURE_NAMES, FEATURE_VERSION } from "../../lib/scan-model/features.ts";

/** The app's label names, in the order of the model's axes. */
const LABELS = ["oil", "redness", "pores"];
/** Below this many people the answers are counted and neither teach nor judge. The pilot has 30
 *  places, and not everyone in it will allow their numbers to be kept or give a photo that can
 *  be read, so this is lower than the 30 that the published levels wait for
 *  (public/models/visible-attributes/manifest.json). */
export const PEOPLE_NEEDED = 20;
/** A number our own pilot does not give out (lib/pilot.ts). */
const ofPartner = (participant) => /^P[1-9]/.test(participant);
/** Photos within this long of a person's first are one visit. */
const VISIT_MS = 12 * 60 * 60 * 1000;

/** Whether a person only ever judges models and never teaches one. */
export const checks = (participant) => createHash("sha256").update(`scan-model:${participant}`).digest()[0] % 2 === 0;

/** Rows made before an input was added are shorter and still count; the loop fills them in. */
function readable({ meta }) {
  const { version, row } = meta.scanInputs ?? {};
  return version === FEATURE_VERSION && row.length <= FEATURE_NAMES.length && !meta.ungradable && !meta.retakeRecommended;
}

export function readLabels(files) {
  const rows = files.flatMap((file) => readFileSync(file, "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)));
  const skipped = { repeated: 0, noPerson: 0, partner: 0, afterReading: 0, noAnswer: 0, noPhoto: 0 };
  const visits = new Map();
  const seen = new Set();
  for (const row of rows.sort((a, b) => a.ts - b.ts)) {
    const person = row.meta?.participantId;
    const name = row.id ?? `${person} ${row.ts}`;
    if (seen.has(name)) skipped.repeated += 1;
    else if (!person) skipped.noPerson += 1;
    else if (ofPartner(person)) skipped.partner += 1;
    else {
      const theirs = visits.get(person) ?? [];
      const latest = theirs.at(-1);
      if (latest && row.ts - latest[0].ts < VISIT_MS) latest.push(row);
      else theirs.push([row]);
      visits.set(person, theirs);
    }
    seen.add(name);
  }
  const kept = [];
  for (const [person, theirs] of visits) {
    for (const visit of theirs) {
      const { labels, meta } = visit[0];
      const photo = visit.find(readable);
      if (meta.labelMode !== "blind") skipped.afterReading += 1;
      else if (!LABELS.every((name) => [0, 1, 2].includes(labels?.[name]))) skipped.noAnswer += 1;
      else if (!photo) skipped.noPhoto += 1;
      // A level is a third of the scale, so it stands for the middle of its third.
      else kept.push({ person, x: photo.meta.scanInputs.row, y: LABELS.map((name) => (labels[name] + 0.5) / 3) });
    }
  }
  const people = new Set(kept.map((row) => row.person)).size;
  const enough = people >= PEOPLE_NEEDED;
  return {
    people,
    skipped,
    teach: enough ? kept.filter((row) => !checks(row.person)) : [],
    check: enough ? kept.filter((row) => checks(row.person)) : [],
  };
}
