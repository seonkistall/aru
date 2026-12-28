/**
 * Fits the scan model to faces whose skin is known: least squares, solved exactly, so the same
 * faces and recipe always give the same weights.
 */
import { CHECK_ONLY, FEATURE_NAMES, FEATURE_VERSION } from "../../lib/scan-model/features.ts";
import { MODEL_AXES, runScanModel, standard } from "../../lib/scan-model/model.ts";

/**
 * How a model is taught. `ridge` keeps a weight small unless the faces insist on it: the inputs
 * say much of the same thing in different words, and without it two of them can grow large and
 * cancel out. `changes` is what the difference between a person's two days counts for against
 * one picture. The app only ever uses that difference, and a model taught on single pictures
 * spends its weights on telling people and lamps apart instead. `inputs` is how many it reads.
 */
export const FIRST_RECIPE = { ridge: 0.03, changes: 0, inputs: FEATURE_NAMES.length };
/** What a round chooses from. */
export const RECIPES = [0, 4, 16, 64].flatMap((changes) => [0.01, 0.03, 0.1].map((ridge) => ({ ...FIRST_RECIPE, ridge, changes })));

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
const short = (v) => Number(v.toPrecision(5));

/** Solves A w = b by elimination. A is symmetric with a positive diagonal. */
function solve(A, b) {
  const rows = A.map((row, i) => [...row, b[i]]);
  const n = rows.length;
  for (let i = 0; i < n; i += 1) {
    for (let r = i + 1; r < n; r += 1) {
      const factor = rows[r][i] / rows[i][i];
      for (let c = i; c <= n; c += 1) rows[r][c] -= factor * rows[i][c];
    }
  }
  const out = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let rest = rows[i][n];
    for (let c = i + 1; c < n; c += 1) rest -= rows[i][c] * out[c];
    out[i] = rest / rows[i][i];
  }
  return out;
}

/** Faces seen on two days as rows to teach: both pictures, and what changed between them. */
export const lessons = (pairs, { changes }) => pairs.flatMap(([before, after]) => (changes ? [before, after, { ...after, from: before, weight: changes }] : [before, after]));

/**
 * @param {{ x: number[], y: (number | null)[], weight?: number, from?: { x: number[], y: number[] } }[]} rows
 *   null = not labelled; with `from`, the row is the difference between the two pictures
 * @returns {Omit<import("../../lib/scan-model/model.ts").ScanModelWeights, "version" | "wobble" | "worth">}
 */
export function train(rows, { ridge, inputs: read } = FIRST_RECIPE) {
  const names = FEATURE_NAMES.slice(0, read);
  const pictures = rows.filter((row) => !row.from);
  const centre = names.map((_, j) => mean(pictures.map((row) => row.x[j])));
  const spread = centre.map((m, j) => Math.sqrt(mean(pictures.map((row) => (row.x[j] - m) ** 2))) || 1);
  const scaled = ({ x }) => names.map((name, j) => (CHECK_ONLY.includes(name) ? 0 : standard(x[j], centre[j], spread[j])));
  // A difference has no starting value, so nothing in it speaks for one.
  const inputs = rows.map((row) => {
    if (!row.from) return [...scaled(row), 1];
    const before = scaled(row.from);
    return [...scaled(row).map((v, j) => v - before[j]), 0];
  });
  const size = names.length + 1;
  const weights = {};
  const start = {};
  MODEL_AXES.forEach((axis, k) => {
    const A = Array.from({ length: size }, () => new Float64Array(size));
    const b = new Float64Array(size);
    let total = 0;
    rows.forEach(({ y, weight = 1, from }, i) => {
      if (y[k] === null) return;
      const answer = from ? y[k] - from.y[k] : y[k];
      total += weight;
      const x = inputs[i];
      for (let r = 0; r < size; r += 1) {
        b[r] += weight * x[r] * answer;
        for (let c = 0; c < size; c += 1) A[r][c] += weight * x[r] * x[c];
      }
    });
    for (let r = 0; r < size - 1; r += 1) A[r][r] += ridge * total;
    const solved = solve(A, b);
    weights[axis] = solved.slice(0, -1).map(short);
    start[axis] = short(solved[size - 1]);
  });
  return { features: FEATURE_VERSION, mean: centre.map(short), std: spread.map(short), weights, start };
}

/** Parts the pairs are split into; each is read by a model taught on the others. */
const PARTS = 4;

/**
 * The recipe whose models read a change best, judged on pairs they were not taught. The people
 * who will judge the round play no part, so however many recipes are tried here, the round's own
 * verdict stays a single try.
 */
export function chooseRecipe(pairs, recipes = RECIPES) {
  const missed = recipes.map((recipe) => {
    const errors = Array.from({ length: PARTS }, (_, part) => {
      const model = train(lessons(pairs.filter((_, i) => i % PARTS !== part), recipe), recipe);
      return pairs.filter((_, i) => i % PARTS === part).map(([before, after]) => {
        const [a, b] = [before, after].map(({ x }) => runScanModel(model, x).value);
        return MODEL_AXES.map((axis, k) => [b[axis] - a[axis], after.y[k] - before.y[k]]);
      });
    }).flat();
    // On the scale that suits each model best, as the round judges it (evaluate.mjs).
    return mean(MODEL_AXES.map((_, k) => {
      const seen = errors.map((row) => row[k]);
      const factor = Math.max(0, seen.reduce((sum, [said, truth]) => sum + said * truth, 0) / (seen.reduce((sum, [said]) => sum + said ** 2, 0) || 1));
      return mean(seen.map(([said, truth]) => Math.abs(factor * said - truth)));
    }));
  });
  const best = missed.indexOf(Math.min(...missed));
  return { recipe: recipes[best], tried: recipes.map(({ ridge, changes }, i) => ({ ridge, changes, error: Number(missed[i].toFixed(4)) })) };
}
