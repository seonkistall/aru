/**
 * What a reading is worth, measured on people it has never seen.
 *
 * The app uses the scan model to say whether someone's skin changed, so that is what is
 * scored: how far off the change it reports is, when the skin moved by a known amount and
 * when it did not move at all. Rank agreement with the true skin is reported beside it.
 */
import { MODEL_AXES, runScanModel } from "../../lib/scan-model/model.ts";
import { random } from "./random.mjs";

const PICTURES = ["home", "again", "later", "changed", "elsewhere"];
const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
const round = (v, digits = 3) => Number(v.toFixed(digits));

export const modelReader = (model) => (picture) => {
  const { value } = runScanModel(model, picture.x);
  return MODEL_AXES.map((axis) => value[axis]);
};
/** The published formula's own numbers, before they are cut into levels. */
export const formulaReader = (picture) => picture.formula.index;

const ranks = (list) => {
  const order = list.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(list.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j += 1;
    for (let k = i; k < j; k += 1) out[order[k][1]] = (i + j - 1) / 2;
    i = j;
  }
  return out;
};
export function spearman(a, b) {
  const [ra, rb] = [ranks(a), ranks(b)];
  const [ma, mb] = [mean(ra), mean(rb)];
  const top = ra.reduce((sum, v, i) => sum + (v - ma) * (rb[i] - mb), 0);
  const bottom = Math.sqrt(ra.reduce((sum, v) => sum + (v - ma) ** 2, 0) * rb.reduce((sum, v) => sum + (v - mb) ** 2, 0));
  return bottom ? top / bottom : 0;
}

/**
 * Per person and axis, lower is better: the error in the change reported at the same place.
 *
 * Each reader's changes are first put on the scale that suits it best, one factor per axis.
 * The app holds a reading against the same model's own wobble, so a model that only answers
 * louder tells nobody anything new and must not win here. The factor is never negative: a
 * model that calls a change the wrong way round does not get it turned over for free.
 */
export function axisErrors(people, read) {
  const seen = people.map((row) => {
    const home = read(row.home);
    const from = (name) => read(row[name]).map((v, k) => v - home[k]);
    return { still: from("later"), moved: from("changed"), truth: row.moved };
  });
  const factor = MODEL_AXES.map((_, k) => {
    const top = seen.reduce((sum, s) => sum + s.moved[k] * s.truth[k], 0);
    const bottom = seen.reduce((sum, s) => sum + s.moved[k] ** 2 + s.still[k] ** 2, 0);
    return bottom ? Math.max(0, top / bottom) : 0;
  });
  return seen.map((s) => factor.map((f, k) => (Math.abs(f * s.still[k]) + Math.abs(f * s.moved[k] - s.truth[k])) / 2));
}
export const changeErrors = (people, read) => axisErrors(people, read).map(mean);

/** One number per person, lower is better: how far the reading is from what they said, once
 *  each reader has the straight line that suits it best. The line never slopes down, for the
 *  same reason. */
export function answerErrors(rows, read) {
  const seen = rows.map((row) => read(row));
  const lines = MODEL_AXES.map((_, k) => {
    const [mx, my] = [mean(seen.map((v) => v[k])), mean(rows.map((row) => row.y[k]))];
    const slope = Math.max(0, seen.reduce((sum, v, i) => sum + (v[k] - mx) * (rows[i].y[k] - my), 0) / (seen.reduce((sum, v) => sum + (v[k] - mx) ** 2, 0) || 1));
    return [my - slope * mx, slope];
  });
  const byPerson = new Map();
  rows.forEach((row, i) => {
    const error = mean(lines.map(([start, slope], k) => Math.abs(start + slope * seen[i][k] - row.y[k])));
    byPerson.set(row.person, [...(byPerson.get(row.person) ?? []), error]);
  });
  return [...byPerson.values()].map(mean);
}

/** Per axis: the error above, agreement with the true skin, and how well a real change stands
 *  out from none. */
export function report(people, read) {
  const errors = axisErrors(people, read);
  const seen = people.map((row) => Object.fromEntries(PICTURES.map((name) => [name, read(row[name])])));
  return Object.fromEntries(MODEL_AXES.map((axis, k) => {
    const toward = people.map((row, i) => {
      const sign = Math.sign(row.moved[k]);
      return { still: sign * (seen[i].later[k] - seen[i].home[k]), moved: sign * (seen[i].changed[k] - seen[i].home[k]) };
    });
    let wins = 0;
    for (const a of toward) for (const b of toward) wins += a.moved > b.still ? 1 : a.moved === b.still ? 0.5 : 0;
    const spread = Math.sqrt(mean(seen.map((s) => (s.home[k] - mean(seen.map((t) => t.home[k]))) ** 2)));
    const gap = (name) => Math.sqrt(mean(seen.map((s) => (s[name][k] - s.home[k]) ** 2)) / 2);
    return [axis, {
      error: round(mean(errors.map((row) => row[k])), 4),
      agreement: round(spearman(seen.map((s) => s.elsewhere[k]), people.map((row) => row.y[k]))),
      changeFound: round(wins / toward.length ** 2),
      // Two pictures of one unchanged skin, as a share of the spread between people.
      samePlace: round(gap("later") / spread),
      otherLight: round(gap("elsewhere") / spread),
    }];
  }));
}

/** Thirds of the melanin the renderer draws, light to dark. */
export const TONES = ["light", "middle", "dark"];
const toneOf = ({ melanin }) => TONES[Math.min(2, Math.max(0, Math.floor(((melanin - 0.05) / 0.95) * 3)))];

/** The challenger against today's model on some of the people, and how far off it is. */
export function among(people, belongs, now, next, seed) {
  const own = people.map((row, i) => i).filter((i) => belongs(people[i]));
  return { people: own.length, error: round(mean(own.map((i) => next[i])), 4), ...compare(own.map((i) => now[i]), own.map((i) => next[i]), seed) };
}
export const byTone = (people, now, next, seed) => Object.fromEntries(TONES.map((tone) => [tone, among(people, (row) => toneOf(row) === tone, now, next, seed)]));

/** How far photos of one unchanged skin sit from each other: the starting value of the app's memory. */
export function wobble(people, read, alike) {
  const rows = people.map((row) => ({ home: read(row.home), again: read(row.again), later: read(row.later), alike: alike(row.home.x, row.later.x) }));
  const days = rows.filter((row) => row.alike);
  const square = (list, name, k) => mean(list.map((row) => (row[name][k] - row.home[k]) ** 2));
  const shot = MODEL_AXES.map((_, k) => Math.sqrt(square(rows, "again", k) / 2));
  // `home` is the middle of the days drawn around it and only `later` strayed, so the day's
  // part of the gap is one day's and is not halved. Both photos carry a shot's part.
  const day = MODEL_AXES.map((_, k) => Math.sqrt(Math.max(0, square(days, "later", k) - 2 * shot[k] ** 2)));
  const named = (list) => Object.fromEntries(MODEL_AXES.map((axis, k) => [axis, round(list[k], 4)]));
  return { shot: named(shot), day: named(day), pairs: days.length };
}

/** How far the reading moves on each axis when the skin really moves a quarter of the scale. */
export function worth(people, read) {
  const moves = people.map((row) => {
    const [home, changed] = [read(row.home), read(row.changed)];
    return MODEL_AXES.map((_, k) => (0.25 * (changed[k] - home[k])) / row.moved[k]);
  });
  return Object.fromEntries(MODEL_AXES.map((axis, k) => [axis, round(mean(moves.map((move) => move[k])), 4)]));
}

/**
 * What the app would have said to people who scan once a week, with the app's own memory.
 *
 * @param {(log: object[]) => object} answer the app's compareWithUsual, with the model filled in
 * @returns shares of people per axis after 1 and 8 weeks. The skin moved: `found` with the
 *   right direction, `missed` where the app said "same". Nothing happened: `falseAlarm` in the
 *   usual place and elsewhere, `same`. And how often the app would not compare at all.
 */
export function diaryReport(diaries, read, light, answer) {
  const entry = (x, week) => ({ ts: week * 7 * 24 * 60 * 60 * 1000, value: Object.fromEntries(read({ x }).map((v, k) => [MODEL_AXES[k], v])), light: light(x) });
  const told = (diary, end, weeks) => {
    const log = [...diary.weeks.slice(-weeks), diary.ends[end]].map(entry);
    const result = answer(log);
    return MODEL_AXES.map((axis) => (result.state === "compared" ? result.axes[axis].verdict : result.state));
  };
  const share = (end, weeks, test) => {
    const said = diaries.map((diary) => told(diary, end, weeks).map((verdict, k) => test(verdict, diary.moved[k])));
    return Object.fromEntries(MODEL_AXES.map((axis, k) => [axis, round(mean(said.map((row) => (row[k] ? 1 : 0))))]));
  };
  const changed = (verdict) => verdict === "up" || verdict === "down";
  const right = (verdict, moved) => verdict === (moved > 0 ? "up" : "down");
  const same = (verdict) => verdict === "same";
  // The refusal is for the whole photo, so any one axis has it.
  const refused = (end, weeks) => share(end, weeks, (verdict) => verdict === "light")[MODEL_AXES[0]];
  const after = (weeks) => ({
    found: share("changed", weeks, right),
    missed: share("changed", weeks, same),
    same: share("still", weeks, same),
    falseAlarm: share("still", weeks, changed),
    falseAlarmElsewhere: share("elsewhere", weeks, changed),
    falseAlarmGlasses: share("glasses", weeks, changed),
    notCompared: { still: refused("still", weeks), changed: refused("changed", weeks), elsewhere: refused("elsewhere", weeks), glasses: refused("glasses", weeks) },
  });
  return { week1: after(1), week8: after(8) };
}

/**
 * Is `next` better than `now` by more than the choice of people could explain? Both read the
 * same people; the people are redrawn 2,000 times, and the gain has to survive 39 of 40 draws.
 */
export function compare(now, next, seed = 1) {
  const gains = now.map((error, i) => error - next[i]);
  const dice = random(seed);
  const draws = Array.from({ length: 2000 }, () => mean(gains.map(() => dice.pick(gains)))).sort((a, b) => a - b);
  return { gain: round(mean(gains), 4), low: round(draws[50], 4), high: round(draws[1949], 4), better: draws[50] > 0 };
}

/** An axis may not pay for a gain in another by getting worse than this, as a share. */
const SLACK = 0.05;
/** Nobody whose skin did not change should hear that it did. More than this share of people on
 *  any axis, and the model does not ship however well it finds real changes. */
const MOST_FALSE_ALARMS = 0.05;

/**
 * Whether the challenger takes over, and why not.
 *
 * Real people outrank drawn ones: better for them is enough, and worse for them is never. So
 * is a model that cries wolf. Without them, or when they cannot tell, it has to be better on
 * drawn people, and better than today's way of teaching is on the very same faces: a new draw
 * of faces alone wins a round now and then. It may not be worse for one skin tone, or on faces
 * with nothing on them, which learning a fringe or a beard could cost, or lose an axis. That loss is counted from the best model kept so far, so a run of rounds cannot each
 * take a little from the same axis.
 *
 * @param {object} round drawn, alike (against today's recipe on this round's faces) and real as
 *   `compare` returns them (alike and real may be null), tones from `byTone`, bare from `among`, falseAlarm the shares
 *   per axis after eight weeks, next and now as `report` returns them
 * @param {object[]} history the lines of history.jsonl
 */
export function decide({ drawn, alike, real, tones, bare, falseAlarm, next, now }, history) {
  if (real && real.high < 0) return { kept: false, why: "worse for real people" };
  const loud = MODEL_AXES.find((axis) => falseAlarm[axis] > MOST_FALSE_ALARMS);
  if (loud) return { kept: false, why: `${loud} called a change where there was none` };
  if (real?.better) return { kept: true, why: "better for real people" };
  if (!drawn.better) return { kept: false, why: "not better by more than chance" };
  if (alike && !alike.better) return { kept: false, why: "no better than today's recipe on the same faces" };
  const worse = TONES.find((tone) => tones[tone].high < 0);
  if (worse) return { kept: false, why: `worse for ${worse} skin` };
  if (bare.high < 0) return { kept: false, why: "worse on bare faces" };
  for (const axis of MODEL_AXES) {
    let fallen = 1;
    for (const round of history) {
      if (!round.kept || round.against === "formula") continue;
      fallen = round.real?.better ? 1 : Math.max(1, (fallen * round.challenger[axis].error) / round.rival[axis].error);
    }
    if ((fallen * next[axis].error) / now[axis].error > 1 + SLACK) return { kept: false, why: `${axis} got worse` };
  }
  return { kept: true, why: "better on people it has not met" };
}
