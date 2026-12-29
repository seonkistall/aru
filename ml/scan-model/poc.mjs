/**
 * The report of a proof of concept with a clinic or a cosmetics company.
 *
 *   npm run scan-model:poc -- --plan plan.json --measurements lab.csv --labels export.jsonl --out report.md
 *   npm run scan-model:poc -- --rehearse 40 --out rehearsal.md     the same report on drawn people
 *
 * The plan holds the instruments and the pass marks and is written before anyone is measured;
 * its fingerprint is printed in the report, so both sides can see that it did not move.
 * It reads files and writes one: nothing is sent anywhere and no model is changed.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import "./app-modules.mjs";
import { MODEL_AXES } from "../../lib/scan-model/model.ts";
import { AGE_BANDS } from "../../lib/tone-bands.ts";
import { formulaReader, modelReader } from "./evaluate.mjs";
import { joinVisits, missing, readMeasurements, readPhotos, readPlan } from "./instruments.mjs";
import { checks } from "./labels.mjs";
import { random } from "./random.mjs";

const { assess, BAND_NEEDED, peopleNeeded } = await import("./validity.mjs");

const { values: options } = parseArgs({
  options: {
    plan: { type: "string" },
    measurements: { type: "string" },
    labels: { type: "string", multiple: true, default: [] },
    rehearse: { type: "string" },
    out: { type: "string" },
  },
});

const PLAN = new URL("../../docs/poc/plan.example.json", import.meta.url);
const NAMES = { oil: "유분", redness: "붉은기", texture: "결" };
const ASKED = { repeat: "반복 일치", agree: "기기와 일치", follow: "변화 추적", beats: "기존 공식보다 나음" };
const SAID = { pass: "통과", fail: "미달", "too few": "인원 부족" };

/** Drawn people as a partner's files would describe them: two photos on the first visit, one
 *  four weeks later, and an instrument that is off by a known amount. */
async function rehearsal(count) {
  const { faces } = await import("./faces.mjs");
  const drawn = await faces("people", 700_000_000, count);
  const dice = random(77);
  const day = 24 * 60 * 60 * 1000;
  return drawn.flatMap((row, i) => {
    const [person, age] = [`P${101 + i}`, AGE_BANDS[i % AGE_BANDS.length]];
    const measured = (skin) => skin.map((v) => v * 100 + dice.normal() * 8);
    const photo = (name, ts) => ({ person, ts, x: row[name].x, formula: row[name].formula, ita: null });
    return [
      { person, visit: "1", at: 0, age, mayTrain: false, measured: measured(row.y), photos: [photo("home", 0), photo("again", 60_000)] },
      { person, visit: "2", at: 28 * day, age, mayTrain: false, measured: measured(row.y.map((v, k) => v + row.moved[k])), photos: [photo("changed", 28 * day)] },
    ];
  });
}

const planText = readFileSync(options.plan ?? PLAN, "utf8");
const plan = readPlan(planText);
const rehearsed = options.rehearse !== undefined;
if (!rehearsed && !(options.plan && options.measurements && options.labels.length)) throw new Error("Give --plan, --measurements and --labels, or --rehearse with a number of drawn people.");

const model = JSON.parse(readFileSync(new URL("../../lib/scan-model/weights.json", import.meta.url), "utf8"));
const origin = readFileSync(new URL("./history.jsonl", import.meta.url), "utf8").trim().split("\n").map((line) => JSON.parse(line)).find((round) => `scan-${round.run}` === model.version);
const learned = Boolean(origin?.labels.teach || origin?.measured?.teach);
const photos = rehearsed ? [] : readPhotos(options.labels);
let visits = rehearsed ? await rehearsal(Number(options.rehearse)) : joinVisits(readMeasurements(readFileSync(options.measurements, "utf8")), photos);
const gaps = rehearsed ? [] : missing(visits, photos);
// A model that learned from people is only ever judged on the half it never learned from.
if (learned) visits = visits.filter((visit) => checks(visit.person));

const fit = (reader) => (photo) => (photo.x && photo.x.length >= model.mean.length ? reader(photo) : null);
const result = assess(visits, fit(modelReader(model)), formulaReader, plan.passMarks);

const number = (v) => (v === null || v === undefined ? "–" : v.toFixed(2));
const range = (r) => (r ? ` (${number(r[0])}~${number(r[1])})` : "");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`), ""];
const axes = MODEL_AXES.map((axis) => [NAMES[axis], result.axes[axis], plan.instruments[axis]]);
const verdicts = axes.flatMap(([, axis]) => Object.values(axis.verdict));
const overall = verdicts.includes("too few") ? "판정 보류 (인원 부족)" : verdicts.includes("fail") ? "일부 미달" : "모두 통과";
// Said beside the verdict and not only in the table: a pass over everyone is not one for each band.
const judged = (kind) => {
  const bands = Object.keys(result.axes.oil[kind]);
  return [bands.filter((band) => MODEL_AXES.every((axis) => result.axes[axis][kind][band].rho !== null)).length, bands.length];
};
const [tones, ages] = [judged("tone"), judged("age")];
const bandTable = (kind, heads) => table(["항목", ...heads], axes.map(([name, axis]) => [name, ...Object.values(axis[kind]).map((band) => (band.rho === null ? `미평가 (${band.people}명)` : `${number(band.rho)}${range(band.range)}, ${band.people}명`))]));

const lost = (why, name) => {
  const count = visits.flatMap((visit) => visit.photos).filter((photo) => photo.why === why).length;
  return count ? `, ${name} ${count}장` : "";
};

const report = [
  `# ${rehearsed ? "가상 리허설: " : ""}${plan.study} 검증 보고서`,
  "",
  ...(rehearsed ? ["> **실제 사람의 결과가 아닙니다.** 컴퓨터로 그린 얼굴과 지어낸 측정값으로 보고서 양식과 계산을 시험한 것입니다. 성능 근거로 인용하지 마세요.", ""] : []),
  `- 판정: **${overall}**. 피부톤 ${tones[1]}개 구간 가운데 ${tones[0]}개, 연령대 ${ages[1]}개 구간 가운데 ${ages[0]}개를 평가했습니다${tones[0] < tones[1] || ages[0] < ages[1] ? " (나머지 구간에는 이 판정을 적용할 수 없습니다)" : ""}.`,
  `- 모델: ${model.version} (사진에서 읽은 숫자로 계산, 화장품용 참고 지표이며 진단이 아님)`,
  `- 계획서 지문: \`${createHash("sha256").update(planText).digest("hex").slice(0, 16)}\` (측정 전에 정한 기준이 바뀌지 않았는지 확인하는 값)`,
  `- 참가자 ${result.people}명, 방문 ${result.visits}회, 사진 ${result.photos}장 가운데 읽을 수 있는 사진 ${result.usable}장${lost("capture", "촬영 조건이 맞지 않은 사진")}${lost("consent", "저장에 동의하지 않은 사진")}${result.unmatched ? `, 사진이 없는 방문 ${result.unmatched}회` : ""}`,
  ...(learned ? ["- 이 모델은 사람의 답이나 측정값으로 배운 적이 있어, 배우는 데 쓰지 않은 절반의 사람으로만 판정했습니다."] : []),
  "",
  "## 판정",
  "",
  ...table(["항목", ...Object.values(ASKED)], axes.map(([name, axis]) => [name, ...Object.keys(ASKED).map((key) => SAID[axis.verdict[key]])])),
  `기준: 반복 일치 ICC ${plan.passMarks.repeat} 이상, 기기와의 순위상관 95% 범위 아래 끝이 ${plan.passMarks.agree} 초과, 변화의 순위상관 95% 범위 아래 끝이 ${plan.passMarks.follow} 초과, 기존 공식과의 차이 95% 범위가 0보다 큼. 항목마다 ${plan.passMarks.people}명 이상일 때만 판정합니다.`,
  "",
  "## 수치",
  "",
  ...table(["항목", "비교한 기기", "ICC", "사진 두 장으로 구분되는 최소 변화", "기기와 순위상관 (95% 범위)", "기존 공식 (95% 범위)", "변화의 순위상관 (95% 범위)"], axes.map(([name, axis, tool]) => [
    name,
    `${tool.name} (${tool.unit})`,
    number(axis.repeat?.icc),
    number(axis.repeat?.smallestChange),
    `${number(axis.agree.rho)}${range(axis.agree.range)}, ${axis.agree.people}명`,
    `${number(axis.formula.rho)}${range(axis.formula.range)}`,
    `${number(axis.follow.rho)}${range(axis.follow.range)}, ${axis.follow.people}명`,
  ])),
  "## 피부톤별과 연령대별",
  "",
  `한 구간이 ${BAND_NEEDED}명보다 적으면 평가하지 않은 것으로 적습니다. 평가하지 않은 구간은 통과가 아닙니다.`,
  "",
  ...bandTable("tone", ["아주 밝음", "밝음", "중간", "태닝", "어두움"]),
  ...bandTable("age", ["10대", "20대", "30대", "40대", "50대", "60대 이상"]),
  "## 몇 명이 필요한가",
  "",
  `순위상관의 95% 범위 아래 끝이 ${plan.passMarks.agree}을 넘으려면 필요한 인원입니다.`,
  "",
  ...table(["실제 상관이", ...[0.5, 0.6, 0.7, 0.8].map(String)], [["필요한 인원", ...[0.5, 0.6, 0.7, 0.8].map((rho) => { const n = peopleNeeded(rho, plan.passMarks.agree); return n ? `${n}명` : "불가"; })]]),
].join("\n");

if (options.out) writeFileSync(options.out, `${report}\n`);
console.log(options.out ? `${overall}. ${options.out}` : report);
// For whoever runs the study and not for the report, which carries no participant's number.
if (gaps.length) console.error(["", `빠진 자료 ${gaps.length}건. 다시 잴 수 있으면 다시 재고, 시각이나 번호를 잘못 적었으면 고치세요.`, ...gaps.map((line) => `- ${line}`)].join("\n"));
