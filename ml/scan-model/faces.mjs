/**
 * Renders many faces across the machine's cores and returns one row of numbers per picture.
 * Also the worker those cores run.
 */
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import "./app-modules.mjs";
import { scanFeatures } from "../../lib/scan-model/features.ts";
import { anotherDay, changedSkin, driftedSkin, glassesFor, isBare, loadMesh, randomScene, renderScene, samePerson, samePhone } from "./render.mjs";

/**
 * @param {"taught" | "people" | "diaries"} job faces to learn from, each on two days in one place,
 *   people photographed five times, or people who scan once a week in the same place
 * @returns {Promise<object[]>} one row for each
 */
export async function faces(job, from, count) {
  // SCAN_MODEL_CORES leaves some of the machine to whoever is using it.
  const cores = Math.max(1, Number(process.env.SCAN_MODEL_CORES) || availableParallelism());
  const share = Math.ceil(count / cores);
  const parts = await Promise.all(
    Array.from({ length: cores }, (_, i) => [from + i * share, Math.min(from + count, from + (i + 1) * share)])
      .filter(([a, b]) => a < b)
      .map(([a, b]) => new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { job, from: a, to: b } });
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", (code) => code && reject(new Error(`renderer stopped with code ${code}`)));
      })),
  );
  return parts.flat();
}

/** The published formula, imported from the app itself so the comparison is with what ships. */
async function publishedFormula() {
  const { analyzeSkin } = await import("../../lib/skin.ts");
  return (frame) => {
    const reads = analyzeSkin(frame, frame.landmarks);
    return reads && { index: [reads.raw.shine, reads.raw.relRedness, reads.raw.cov], level: [reads.oil.level, reads.redness.level, reads.pores.level], refused: reads.retakeRecommended };
  };
}

/** How far the skin is moved in the "changed" picture, on the 0 to 1 scale. */
const STEP = 0.4;
/** How many weeks a diary runs before the week it is judged on. */
const WEEKS = 8;

const short = (row) => row && row.map((v) => Number(v.toPrecision(6)));

async function work({ job, from, to }) {
  const mesh = loadMesh();
  const rows = [];
  if (job === "taught") {
    for (let i = from; i < to; i += 1) {
      const scene = randomScene(i, "taught");
      const days = [scene, driftedSkin(anotherDay(scene, i), i)].map((day, shot) => {
        const frame = renderScene(mesh, day, { shot: shot * 2 });
        return { x: short(scanFeatures(frame, frame.landmarks)), y: [day.oil, day.redness, day.texture] };
      });
      if (days.every((day) => day.x)) rows.push(days);
    }
    return rows;
  }
  if (job === "diaries") {
    for (let person = from; person < to; person += 1) {
      const who = randomScene(person, "taught");
      const home = samePerson(who, randomScene(person * 100, "unseen"));
      const day = (i) => anotherDay(home, person * 100 + i);
      const read = (scene, shot) => {
        const frame = renderScene(mesh, scene, { shot });
        return short(scanFeatures(frame, frame.landmarks));
      };
      const weeks = Array.from({ length: WEEKS }, (_, i) => read(day(i + 1), i));
      // The next week four ways: nothing happened, the skin moved, the person was elsewhere, or
      // they kept their glasses on.
      const ends = {
        still: read(day(WEEKS + 1), WEEKS),
        changed: read(changedSkin(day(WEEKS + 1), STEP), WEEKS),
        elsewhere: read(samePhone(home, samePerson(who, randomScene(person * 100 + 99, "unseen"))), WEEKS),
        glasses: read({ ...day(WEEKS + 1), glasses: glassesFor(person) }, WEEKS),
      };
      if ([...weeks, ...Object.values(ends)].every(Boolean)) rows.push({ person, weeks, ends, moved: [who.oil, who.redness, who.texture].map((v) => (v > 0.5 ? -STEP : STEP)) });
    }
    return rows;
  }
  const formula = await publishedFormula();
  for (let person = from; person < to; person += 1) {
    // Every light here is of the kind the model was not taught.
    const who = randomScene(person, "taught");
    const home = samePerson(who, randomScene(person * 10 + 1, "unseen"));
    const later = anotherDay(home, person * 10 + 2);
    const pictures = {
      home: [home, 0],
      again: [home, 1],
      later: [later, 2],
      changed: [changedSkin(later, STEP), 3],
      elsewhere: [samePhone(home, samePerson(who, randomScene(person * 10 + 3, "unseen"))), 4],
    };
    const row = { person, melanin: who.melanin, bare: isBare(who), y: [who.oil, who.redness, who.texture], moved: [who.oil, who.redness, who.texture].map((v) => (v > 0.5 ? -STEP : STEP)) };
    for (const [name, [scene, shot]] of Object.entries(pictures)) {
      const frame = renderScene(mesh, scene, { shot });
      row[name] = { x: short(scanFeatures(frame, frame.landmarks)), formula: formula(frame) };
    }
    if (Object.keys(pictures).every((name) => row[name].x && row[name].formula)) rows.push(row);
  }
  return rows;
}

if (!isMainThread && workerData?.job) parentPort.postMessage(await work(workerData));
