/**
 * One round of the scan model improving itself.
 *
 *   npm run scan-model:improve                    one round, keeps the winner
 *   npm run scan-model:improve -- --dry-run       the same, changes no file
 *   npm run scan-model:improve -- --labels a.jsonl --labels b.jsonl
 *   npm run scan-model:improve -- --labels a.jsonl --measurements lab.csv
 *
 * A round draws faces nobody has used before, each on two days, and picks its own recipe on
 * them. It teaches a challenger on them and on what is known of real people, if there are
 * enough: an instrument's numbers where a partner measured them (instruments.mjs), else their
 * own answers. Then the challenger and today's model read people neither has met. It takes over
 * only when it is better by more than that choice of people could explain, and better than
 * today's recipe on the same faces. Every round, kept or not, adds a line to history.jsonl.
 *
 * A round needs something new to try: an input in features.ts, a kind of face or light in
 * render.mjs, a recipe in train.mjs, or real people. See docs/scan-model.md.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import "./app-modules.mjs";
import { captureLight, FEATURE_NAMES, FEATURE_VERSION } from "../../lib/scan-model/features.ts";
import { among, answerErrors, byTone, changeErrors, compare, decide, diaryReport, formulaReader, modelReader, report, wobble, worth } from "./evaluate.mjs";
import { faces } from "./faces.mjs";
import { joinVisits, measuredAnswers, readMeasurements, readPhotos } from "./instruments.mjs";
import { PEOPLE_NEEDED, readLabels } from "./labels.mjs";
import { chooseRecipe, FIRST_RECIPE, lessons, train } from "./train.mjs";

const { compareWithUsual, sameLight } = await import("../../lib/scan-memory.ts");

const { values: options } = parseArgs({
  options: {
    faces: { type: "string", default: "1500" },
    people: { type: "string", default: "240" },
    diaries: { type: "string", default: "100" },
    labels: { type: "string", multiple: true, default: [] },
    measurements: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

const WEIGHTS = new URL("../../lib/scan-model/weights.json", import.meta.url);
const HISTORY = new URL("./history.jsonl", import.meta.url);
/** How much one real answer counts for against one rendered face. */
const ANSWER_WEIGHT = 30;

const history = existsSync(HISTORY) ? readFileSync(HISTORY, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const champion = JSON.parse(readFileSync(WEIGHTS, "utf8"));
const reigning = champion.version ? champion : null;
const run = history.length + 1;
const say = (text) => console.log(text);
const labels = readLabels(options.labels);
const measured = options.measurements ? measuredAnswers(joinVisits(readMeasurements(readFileSync(options.measurements, "utf8")), readPhotos(options.labels))) : { people: 0, teach: [], check: [] };
// An instrument outranks an answer. The two are never mixed: their scales are not the same.
const known = measured.teach.length ? measured : labels;

if (reigning) {
  const origin = history.filter((round) => round.kept).at(-1);
  // The round's number picks its faces, so a lost history would judge on faces already used.
  if (reigning.version !== `scan-${origin?.run}`) throw new Error(`history.jsonl does not hold the round that made ${reigning.version}`);
  // Otherwise today's model would read the wrong numbers and lose to anything.
  if (reigning.features !== FEATURE_VERSION || origin.inputs.some((name, i) => name !== FEATURE_NAMES[i])) throw new Error("An input today's model reads was moved or changed. Leave the old ones as they are and add new ones at the end.");
  // Otherwise what it learned from people would be lost to a model that only knows drawn faces.
  if ((origin.labels.teach || origin.measured?.teach) && !known.teach.length) throw new Error(`${reigning.version} learned from real people. Pass every label export and measurement file so far.`);
}
say(`Round ${run}. ${reigning ? `Today's model is ${reigning.version}` : "There is no model yet"}.`);
if (options.labels.length) say(`Labels: ${labels.people} people with answers given before a reading (${PEOPLE_NEEDED} needed), left out: ${JSON.stringify(labels.skipped)}`);

if (options.measurements) say(`Measurements: ${measured.people} people who may teach and have a photo from the same visit (${PEOPLE_NEEDED} needed)`);

// Each round owns a million numbers, so a face is never drawn twice. A dry run has its own:
// trying things on the people who will judge the round would let a lucky one through.
const seed = run * 1_000_000 + (options["dry-run"] ? 250_000 : 0);
const taught = await faces("taught", seed, Number(options.faces));
// An answer from before an input was added gets that input's middle value.
const middle = FEATURE_NAMES.map((_, j) => taught.reduce((sum, [first]) => sum + first.x[j], 0) / taught.length);
const whole = (row) => ({ ...row, x: [...row.x, ...middle.slice(row.x.length)] });
const [teach, check] = [known.teach.map(whole), known.check.map(whole)];
const taughtBy = (recipe) => train([...lessons(taught, recipe), ...teach.map((row) => ({ ...row, weight: ANSWER_WEIGHT }))], recipe);
const { recipe, tried } = chooseRecipe(taught);
const learned = taughtBy(recipe);
say(`Taught on ${taught.length} faces, each on two days, and ${teach.length} answers. Recipe: ${JSON.stringify(recipe)}`);
const people = await faces("people", seed + 500_000, Number(options.people));

const read = modelReader(learned);
const rival = reigning ? modelReader(reigning) : formulaReader;
const [before, after] = [changeErrors(people, rival), changeErrors(people, read)];
const drawn = compare(before, after, run);
// The control: today's way of teaching, on this round's faces.
const usual = reigning && (history.filter((round) => round.kept).at(-1).recipe ?? { ...FIRST_RECIPE, inputs: reigning.mean.length });
const alike = usual && compare(changeErrors(people, modelReader(taughtBy(usual))), after, run);
const tones = byTone(people, before, after, run);
const bare = among(people, (row) => row.bare, before, after, run);
const [next, now, formula] = [report(people, read), report(people, rival), report(people, formulaReader)];
const real = reigning && check.length ? compare(answerErrors(check, rival), answerErrors(check, read), run) : null;

const table = (name, rows) => Object.entries(rows).map(([axis, row]) => ({ reader: name, axis, ...row }));
console.table([...table("formula", formula), ...(reigning ? table("today", now) : []), ...table("challenger", next)]);
const range = ({ gain, low, high }) => `lower by ${gain} (95% range ${low} to ${high})`;
say(`Error in the change it reports, against ${reigning ? "today's model" : "the formula"}: ${range(drawn)}.`);
if (alike) say(`Against today's recipe on the same faces: ${range(alike)}.`);
for (const [tone, row] of Object.entries(tones)) say(`  ${tone} skin, ${row.people} people: ${range(row)}.`);
say(`  nothing on the face, ${bare.people} people: ${range(bare)}.`);
if (real) say(`Distance from the answers of ${new Set(check.map((row) => row.person)).size} real people: ${range(real)}.`);

const { pairs, ...steady } = wobble(people, read, (a, b) => sameLight(captureLight(a), captureLight(b)));
const answers = { wobble: steady, worth: worth(people, read) };
// What people would have been told. Only a false alarm decides anything.
const weekly = diaryReport(await faces("diaries", seed + 700_000, Number(options.diaries)), read, captureLight, (log) => compareWithUsual(log, answers));
say(`A photo a week, as the app would answer: ${JSON.stringify(weekly)}`);
const { kept, why } = decide({ drawn, alike, real, tones, bare, falseAlarm: weekly.week8.falseAlarm, next, now }, history);
const version = `scan-${run}`;
say(kept ? `Kept: ${version} takes over, ${why}.` : `Not kept: ${why}.`);

if (!options["dry-run"]) {
  if (kept) writeFileSync(WEIGHTS, `${JSON.stringify({ version, ...learned, ...answers })}\n`);
  const line = { run, date: new Date().toISOString().slice(0, 10), against: reigning?.version ?? "formula", kept, why, inputs: FEATURE_NAMES, recipe, tried, faces: taught.length, people: people.length, labels: { people: labels.people, teach: labels.teach.length, check: labels.check.length }, measured: { people: measured.people, teach: measured.teach.length, check: measured.check.length }, drawn, alike, real, tones, bare, challenger: next, rival: now, formula, ...answers, alikePairs: pairs, weekly };
  appendFileSync(HISTORY, `${JSON.stringify(line)}\n`);
}
