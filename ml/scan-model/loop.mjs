/**
 * One round of the scan model improving itself.
 *
 *   npm run scan-model:improve                    one round, keeps the winner
 *   npm run scan-model:improve -- --dry-run       the same, changes no file
 *   npm run scan-model:improve -- --labels a.jsonl --labels b.jsonl
 *
 * A round teaches a challenger on faces nobody has used before and on the answers of real
 * people, if there are enough, and lets it and today's model read people neither has met.
 * The challenger takes over only when it is better by more than that choice of people could
 * explain. Every round, kept or not, adds a line to history.jsonl.
 *
 * A round needs something new to try: an input in features.ts, a kind of face or light in
 * render.mjs, or answers from people. More faces of the same kind change nothing, and a
 * bigger model does worse. See docs/scan-model.md.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import "./app-modules.mjs";
import { captureLight, FEATURE_NAMES, FEATURE_VERSION } from "../../lib/scan-model/features.ts";
import { answerErrors, changeErrors, compare, decide, diaryReport, formulaReader, modelReader, report, wobble, worth } from "./evaluate.mjs";
import { faces } from "./faces.mjs";
import { PEOPLE_NEEDED, readLabels } from "./labels.mjs";
import { train } from "./train.mjs";

const { compareWithUsual, sameLight } = await import("../../lib/scan-memory.ts");

const { values: options } = parseArgs({
  options: {
    faces: { type: "string", default: "3000" },
    people: { type: "string", default: "240" },
    diaries: { type: "string", default: "100" },
    labels: { type: "string", multiple: true, default: [] },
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

if (reigning) {
  const origin = history.filter((round) => round.kept).at(-1);
  // The round's number picks its faces, so a lost history would judge on faces already used.
  if (reigning.version !== `scan-${origin?.run}`) throw new Error(`history.jsonl does not hold the round that made ${reigning.version}`);
  // Otherwise today's model would read the wrong numbers and lose to anything.
  if (reigning.features !== FEATURE_VERSION || origin.inputs.some((name, i) => name !== FEATURE_NAMES[i])) throw new Error("An input today's model reads was moved or changed. Leave the old ones as they are and add new ones at the end.");
  // Otherwise what it learned from people would be lost to a model that only knows drawn faces.
  if (origin.labels.teach && !labels.teach.length) throw new Error(`${reigning.version} learned from real people. Pass every label export so far with --labels.`);
}
say(`Round ${run}. ${reigning ? `Today's model is ${reigning.version}` : "There is no model yet"}.`);
if (options.labels.length) say(`Labels: ${labels.people} people with answers given before a reading (${PEOPLE_NEEDED} needed), left out: ${JSON.stringify(labels.skipped)}`);

// Each round owns a million numbers, so a face is never drawn twice. A dry run has its own:
// trying things on the people who will judge the round would let a lucky one through.
const seed = run * 1_000_000 + (options["dry-run"] ? 250_000 : 0);
const taught = await faces("taught", seed, Number(options.faces));
// An answer from before an input was added gets that input's middle value.
const middle = FEATURE_NAMES.map((_, j) => taught.reduce((sum, row) => sum + row.x[j], 0) / taught.length);
const whole = (row) => ({ ...row, x: [...row.x, ...middle.slice(row.x.length)] });
const [teach, check] = [labels.teach.map(whole), labels.check.map(whole)];
const learned = train([...taught, ...teach.map((row) => ({ ...row, weight: ANSWER_WEIGHT }))]);
say(`Taught on ${taught.length} faces and ${teach.length} answers.`);
const people = await faces("people", seed + 500_000, Number(options.people));

const read = modelReader(learned);
const rival = reigning ? modelReader(reigning) : formulaReader;
const drawn = compare(changeErrors(people, rival), changeErrors(people, read), run);
const [next, now, formula] = [report(people, read), report(people, rival), report(people, formulaReader)];
const real = reigning && check.length ? compare(answerErrors(check, rival), answerErrors(check, read), run) : null;
const { kept, why } = decide({ drawn, real, next, now }, history);

const table = (name, rows) => Object.entries(rows).map(([axis, row]) => ({ reader: name, axis, ...row }));
console.table([...table("formula", formula), ...(reigning ? table("today", now) : []), ...table("challenger", next)]);
const range = ({ gain, low, high }) => `lower by ${gain} (95% range ${low} to ${high})`;
say(`Error in the change it reports, against ${reigning ? "today's model" : "the formula"}: ${range(drawn)}.`);
if (real) say(`Distance from the answers of ${new Set(check.map((row) => row.person)).size} real people: ${range(real)}.`);

const { pairs, ...steady } = wobble(people, read, (a, b) => sameLight(captureLight(a), captureLight(b)));
const answers = { wobble: steady, worth: worth(people, read) };
// What people would have been told. For the reader of the log; it decides nothing.
const weekly = diaryReport(await faces("diaries", seed + 700_000, Number(options.diaries)), read, captureLight, (log) => compareWithUsual(log, answers));
say(`A photo a week, as the app would answer: ${JSON.stringify(weekly)}`);
const version = `scan-${run}`;
say(kept ? `Kept: ${version} takes over, ${why}.` : `Not kept: ${why}.`);

if (!options["dry-run"]) {
  if (kept) writeFileSync(WEIGHTS, `${JSON.stringify({ version, ...learned, ...answers })}\n`);
  const line = { run, date: new Date().toISOString().slice(0, 10), against: reigning?.version ?? "formula", kept, why, inputs: FEATURE_NAMES, faces: taught.length, people: people.length, labels: { people: labels.people, teach: teach.length, check: check.length }, drawn, real, challenger: next, rival: now, formula, ...answers, alikePairs: pairs, weekly };
  appendFileSync(HISTORY, `${JSON.stringify(line)}\n`);
}
