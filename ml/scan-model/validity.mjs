/**
 * Does the scan model agree with an instrument? The arithmetic behind the POC report.
 *
 * Four questions, each per axis, each decided by a rule written down before the data:
 * do two photos of one visit agree (repeat), does the reading follow the instrument from
 * person to person (agree), does it follow the same person from visit to visit (follow), and
 * does it do so better than the formula already on the screen (beats).
 */
import { MODEL_AXES } from "../../lib/scan-model/model.ts";
import { AGE_BANDS, toneBandFromIta, TONE_BAND_LOWER_BOUNDS } from "../../lib/tone-bands.ts";
import { spearman } from "./evaluate.mjs";
import { random } from "./random.mjs";

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
const round = (v, digits = 3) => Number(v.toFixed(digits));
const DRAWS = 2000;
/** Below this many people a band of skin tone or age is reported as not evaluated, as everywhere in ml/. */
export const BAND_NEEDED = 20;

/** The middle 95% of a statistic when the people are drawn again. Null under five people. */
export function interval(people, statistic, seed = 1) {
  if (people.length < 5) return null;
  const dice = random(seed);
  const draws = Array.from({ length: DRAWS }, () => statistic(people.map(() => dice.pick(people)))).sort((a, b) => a - b);
  return [round(draws[DRAWS * 0.025]), round(draws[DRAWS * 0.975 - 1])];
}

/**
 * Agreement of repeated photos, from a one-way analysis of variance: ICC(1), the share of the
 * spread that is between visits and not between photos of one visit, and the smallest change
 * between two photos that is not just the photos (95%).
 */
export function repeatability(groups) {
  const repeated = groups.filter((group) => group.length > 1);
  if (repeated.length < 2) return null;
  const all = repeated.flat();
  const grand = mean(all);
  const within = repeated.reduce((sum, group) => sum + group.reduce((s, v) => s + (v - mean(group)) ** 2, 0), 0) / (all.length - repeated.length);
  const between = repeated.reduce((sum, group) => sum + group.length * (mean(group) - grand) ** 2, 0) / (repeated.length - 1);
  // Photos per visit, corrected for visits that hold more of them than others.
  const size = (all.length - repeated.reduce((sum, group) => sum + group.length ** 2, 0) / all.length) / (repeated.length - 1);
  const icc = (between - within) / (between + (size - 1) * within);
  return { visits: repeated.length, icc: Number.isFinite(icc) ? round(icc) : 0, smallestChange: round(1.96 * Math.SQRT2 * Math.sqrt(within), 4) };
}

/** Rank agreement with its 95% range over people. Each entry is one person's [reading, measured]. */
export function agreement(points, seed) {
  if (points.length < 5) return { people: points.length, rho: null, range: null };
  const rho = (list) => spearman(list.map((p) => p[0]), list.map((p) => p[1]));
  return { people: points.length, rho: round(rho(points)), range: interval(points, rho, seed) };
}

/** How many people a study needs for the lower end of the range to clear `floor` when the true
 *  agreement is `rho` (Bonett and Wright's standard error for Spearman's rho). */
export function peopleNeeded(rho, floor) {
  if (rho <= floor) return null;
  for (let n = 10; n <= 5000; n += 1) if (Math.tanh(Math.atanh(rho) - 1.96 * Math.sqrt((1 + rho ** 2 / 2) / (n - 3))) > floor) return n;
  return null;
}

const readings = (photos, read, k) => photos.filter((photo) => photo.x && Number.isFinite(read(photo)?.[k])).map((photo) => read(photo)[k]);

/** @param visits what joinVisits returns; @param rules the plan's pass marks */
export function assess(visits, read, formula, rules) {
  const photos = visits.flatMap((visit) => visit.photos);
  const byPerson = Map.groupBy(visits, (visit) => visit.person);
  const axes = Object.fromEntries(MODEL_AXES.map((axis, k) => {
    const value = (visit, reader) => {
      const list = readings(visit.photos, reader, k);
      return list.length && visit.measured[k] !== null ? [mean(list), visit.measured[k]] : null;
    };
    // The first usable visit speaks for a person, so nobody counts twice.
    const firsts = (reader, keep = () => true) => [...byPerson.values()].flatMap((own) => {
      const point = own.filter(keep).map((visit) => value(visit, reader)).find(Boolean);
      return point ? [point] : [];
    });
    const steps = (reader) => [...byPerson.values()].flatMap((own) => {
      const points = own.map((visit) => value(visit, reader)).filter(Boolean);
      return points.length > 1 ? [[points.at(-1)[0] - points[0][0], points.at(-1)[1] - points[0][1]]] : [];
    });
    const repeat = repeatability(visits.map((visit) => readings(visit.photos, read, k)));
    const agree = agreement(firsts(read), k + 1);
    const usual = agreement(firsts(formula), k + 1);
    const follow = agreement(steps(read), k + 11);
    const within = (names, bandOf) => Object.fromEntries(names.map((band) => {
      const points = firsts(read, (visit) => bandOf(visit) === band);
      return [band, points.length < BAND_NEEDED ? { people: points.length, rho: null, range: null } : agreement(points, k + 21)];
    }));
    const tone = within(TONE_BAND_LOWER_BOUNDS.map(([band]) => band), (visit) => toneBandFromIta(visit.photos.find((photo) => photo.x)?.ita));
    const age = within(AGE_BANDS, (visit) => visit.age);
    // Both readers on the same people, drawn together, so the difference has a range of its own.
    const both = [...byPerson.values()].flatMap((own) => {
      const visit = own.find((one) => value(one, read) && value(one, formula));
      return visit ? [[value(visit, read)[0], value(visit, formula)[0], visit.measured[k]]] : [];
    });
    const lead = (list) => spearman(list.map((p) => p[0]), list.map((p) => p[2])) - spearman(list.map((p) => p[1]), list.map((p) => p[2]));
    const beats = both.length < 5 ? null : { gain: round(lead(both)), range: interval(both, lead, k + 31) };
    const enough = (n) => n >= rules.people;
    const mark = (ready, passed) => (ready ? (passed ? "pass" : "fail") : "too few");
    return [axis, { repeat, agree, formula: usual, follow, tone, age, beats, verdict: {
      repeat: mark(repeat && enough(repeat.visits), repeat?.icc >= rules.repeat),
      agree: mark(enough(agree.people), agree.range?.[0] > rules.agree),
      follow: mark(enough(follow.people), follow.range?.[0] > rules.follow),
      beats: mark(beats && enough(both.length), beats?.range?.[0] > 0),
    } }];
  }));
  return { people: byPerson.size, visits: visits.length, photos: photos.length, usable: photos.filter((photo) => photo.x).length, unmatched: visits.filter((visit) => !visit.photos.length).length, axes };
}
