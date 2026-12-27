/**
 * Fits the scan model to faces whose skin is known: least squares, solved exactly, so there
 * is nothing to tune and the same faces always give the same weights.
 */
import { CHECK_ONLY, FEATURE_NAMES, FEATURE_VERSION } from "../../lib/scan-model/features.ts";
import { MODEL_AXES, standard } from "../../lib/scan-model/model.ts";

/** Keeps a weight small unless the faces insist on it. The inputs say much of the same thing
 *  in different words, and without this two of them can grow large and cancel out. */
const RIDGE = 0.03;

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

/**
 * @param {{ x: number[], y: (number | null)[], weight?: number }[]} rows null = not labelled
 * @returns {Omit<import("../../lib/scan-model/model.ts").ScanModelWeights, "version" | "wobble" | "worth">}
 */
export function train(rows) {
  const centre = FEATURE_NAMES.map((_, j) => mean(rows.map((row) => row.x[j])));
  const spread = centre.map((m, j) => Math.sqrt(mean(rows.map((row) => (row.x[j] - m) ** 2))) || 1);
  const inputs = rows.map((row) => [...row.x.map((v, j) => (CHECK_ONLY.includes(FEATURE_NAMES[j]) ? 0 : standard(v, centre[j], spread[j]))), 1]);
  const size = FEATURE_NAMES.length + 1;
  const weights = {};
  const start = {};
  MODEL_AXES.forEach((axis, k) => {
    const A = Array.from({ length: size }, () => new Float64Array(size));
    const b = new Float64Array(size);
    let total = 0;
    rows.forEach(({ y, weight = 1 }, i) => {
      if (y[k] === null) return;
      total += weight;
      const x = inputs[i];
      for (let r = 0; r < size; r += 1) {
        b[r] += weight * x[r] * y[k];
        for (let c = 0; c < size; c += 1) A[r][c] += weight * x[r] * x[c];
      }
    });
    for (let r = 0; r < size - 1; r += 1) A[r][r] += RIDGE * total;
    const solved = solve(A, b);
    weights[axis] = solved.slice(0, -1).map(short);
    start[axis] = short(solved[size - 1]);
  });
  return { features: FEATURE_VERSION, mean: centre.map(short), std: spread.map(short), weights, start };
}
