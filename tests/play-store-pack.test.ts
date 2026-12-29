import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { firstVisitLang } from "@/lib/i18n";
import { EN } from "@/lib/i18n/en";

const root = resolve(import.meta.dirname, "..");
const HANGUL = /[가-힣]/;
const docs = [
  "listing-ko.md",
  "listing-en.md",
  "data-safety.md",
  "privacy-policy-review.md",
  "content-rating.md",
  "reviewer-instructions.md",
  "release-notes-1.1.0.md",
  "internal-test-checklist.md",
];
const images = [
  "app-icon-512.png",
  "feature-graphic-1024x500.png",
  "phone-01-home.png",
  "phone-02-scan.png",
  "phone-03-report.png",
  "phone-04-routine.png",
];

function file(path: string) {
  return resolve(root, "docs", "play-store", path);
}

function pngSize(path: string) {
  const buffer = readFileSync(path);
  expect(buffer.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Every message id passed to t("…") somewhere under app/ that the English dictionary has. */
function renderedMessageIds() {
  const ids = new Set<string>();
  for (const path of readdirSync(resolve(root, "app"), { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(path)) continue;
    for (const match of readFileSync(resolve(root, "app", path), "utf8").matchAll(/\bt\("([^"]+)"/g)) {
      if (match[1] in EN) ids.add(match[1]);
    }
  }
  return ids;
}

/** Every bold span, written either way Markdown allows (**…** or __…__), hard wraps folded to one space. */
function boldLabels(markdown: string) {
  return [...markdown.matchAll(/(\*\*|__)([\s\S]+?)\1/g)].map((match) => ({
    raw: match[0],
    label: match[2].replace(/\s+/g, " "),
    end: match.index + match[0].length,
  }));
}

function field(markdown: string, heading: string, nextHeading: string) {
  const start = markdown.indexOf(`## ${heading}`);
  const end = markdown.indexOf(`## ${nextHeading}`, start + heading.length);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return markdown.slice(start + heading.length + 3, end).trim().replace(/^`|`$/g, "");
}

describe("Google Play submission pack", () => {
  it("contains every listing and policy worksheet", () => {
    for (const name of docs) expect(existsSync(file(name)), name).toBe(true);
  });

  it("keeps Korean and English listing copy inside Play limits", () => {
    for (const name of ["listing-ko.md", "listing-en.md"]) {
      const listing = readFileSync(file(name), "utf8");
      const shortDescription = field(listing, "Short description", "Full description");
      const fullDescription = field(listing, "Full description", "Claims checklist");

      expect([...shortDescription].length).toBeLessThanOrEqual(80);
      expect([...shortDescription].length).toBeGreaterThan(20);
      expect([...fullDescription].length).toBeLessThanOrEqual(4000);
      expect([...fullDescription].length).toBeGreaterThan(300);
      expect(`${shortDescription}\n${fullDescription}`).not.toMatch(
        /진단|치료|완치|효과 보장|실시간 가격|제휴 링크|diagnos|treat|cure|guaranteed effect|live price|affiliate link/i,
      );
    }
  });

  it("ships exact store graphics and Play-compatible phone screenshots", () => {
    for (const name of images) expect(existsSync(file(`assets/${name}`)), name).toBe(true);
    expect(pngSize(file("assets/app-icon-512.png"))).toEqual({ width: 512, height: 512 });
    expect(pngSize(file("assets/feature-graphic-1024x500.png"))).toEqual({ width: 1024, height: 500 });

    for (const name of images.filter((image) => image.startsWith("phone-"))) {
      const { width, height } = pngSize(file(`assets/${name}`));
      expect(width).toBeGreaterThanOrEqual(320);
      expect(height).toBeGreaterThanOrEqual(320);
      expect(width).toBeLessThanOrEqual(3840);
      expect(height).toBeLessThanOrEqual(3840);
      expect(Math.max(width, height)).toBeLessThanOrEqual(Math.min(width, height) * 2);
    }
  });

  it("walks the reviewer through the buttons the app has now", () => {
    const reviewer = readFileSync(file("reviewer-instructions.md"), "utf8");
    const steps: [label: string, screen: string][] = [
      ["사진 없이 질문 5개로 찾기", "app/page.tsx"],
      ["얼굴 찍고 제품 찾기", "app/page.tsx"],
      ["오늘의 포인트", "app/scan/todays-point.tsx"],
      ["나에게 맞는 제품 보기", "app/report/page.tsx"],
      ["루틴", "app/report/page.tsx"],
      ["개인정보와 동의", "app/report/page.tsx"],
      ["카메라로 살펴보기", "app/scan/page.tsx"],
      ["카메라 없이 질문 5개로 시작하기", "app/scan/page.tsx"],
    ];
    for (const [label, screen] of steps) {
      expect(reviewer, label).toContain(`(${label})`);
      expect(readFileSync(resolve(root, screen), "utf8"), screen).toContain(`t("${label}")`);
    }
    expect(reviewer).toContain("`/privacy`");
  });

  /**
   * The test above only checks the labels it lists. Step 6 of the camera path once named **AI 분석 전송(선택)**, an id no component renders in any language
   * (the toggle is t("더 자세한 AI 분석")), and nothing checked it. So every bold label
   * must be either a message id rendered through t("…") under app/ or that id's English
   * text from lib/i18n/en.ts.
   *
   * Found by the cycle 122 bug hunt.
   */
  it("bolds only labels the app renders", () => {
    const reviewer = readFileSync(file("reviewer-instructions.md"), "utf8");
    const ids = renderedMessageIds();
    const english = new Set([...ids].map((id) => EN[id]));
    const labels = boldLabels(reviewer).map((bold) => bold.label);

    expect(labels.length).toBeGreaterThan(0);
    expect(labels.filter((label) => !(HANGUL.test(label) ? ids.has(label) : english.has(label)))).toEqual([]);
  });

  // Both checks above and below read labels through boldLabels: either bold syntax, and
  // a label hard-wrapped across lines, must reach them.
  it("finds a bold label written with underscores or wrapped across lines", () => {
    expect(boldLabels("a __AI 분석 전송(선택)__ b **Privacy &\n   consent** c").map((bold) => bold.label)).toEqual(["AI 분석 전송(선택)", "Privacy & consent"]);
  });

  /**
   * The survey-derived request /report used to make (`/api/reason`, and OpenAI behind it)
   * was removed in the 2026-12 redesign, so the worksheet may say the answers stay on the
   * device. This holds the two together: the claim is only allowed while no consumer
   * screen but the consented scan and the email opt-in posts anywhere.
   */
  it("says the survey stays on the device, and the code agrees", () => {
    const worksheet = readFileSync(file("data-safety.md"), "utf8");
    expect(worksheet).toMatch(/설문 답변[^\n]*브라우저 저장소에만 보관/);
    expect(worksheet).not.toContain("/api/reason");
    expect(worksheet).not.toContain("AI 분석 전송(선택)");
    const requests = readdirSync(resolve(root, "app"), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name) && !/^(api|ops|pilot|eval)\//.test(name))
      .flatMap((name) => [...readFileSync(resolve(root, "app", name), "utf8").matchAll(/fetch\(\s*["'`](\/api\/[a-z/-]*)/g)].map((hit) => hit[1]));
    expect(requests.sort()).toEqual(["/api/analyze", "/api/reengage/subscribe", "/api/reengage/unsubscribe"]);
  });

  /**
   * A first launch follows the device language and is English when ARU does not speak it
   * (`firstVisitLang`), so a reviewer may meet either text. Each bold label is the English
   * one, followed in parentheses by the Korean id it comes from.
   */
  it("gives each label in English with its Korean in parentheses, and says which one shows first", () => {
    expect(firstVisitLang("/", ["fr-FR"])).toBe("en");
    expect(firstVisitLang("/", ["ko-KR", "en-US"])).toBe("ko");
    expect(readFileSync(file("reviewer-instructions.md"), "utf8")).toContain("the first launch follows the device language");
    const reviewer = readFileSync(file("reviewer-instructions.md"), "utf8");
    const ids = renderedMessageIds();
    const mismatched = boldLabels(reviewer)
      .filter((bold) => {
        const id = /^\s+\(([^)]+)\)/.exec(reviewer.slice(bold.end))?.[1];
        return !id || !ids.has(id) || EN[id] !== bold.label;
      })
      .map((bold) => bold.raw);

    expect(mismatched).toEqual([]);
  });

  it("records the conditional new-personal-account Play gates", () => {
    const checklist = readFileSync(file("internal-test-checklist.md"), "utf8");
    expect(checklist).toContain(
      "2023-11-13 이후 생성된 개인 계정이면 Play Console 모바일 앱에서 실제 Android 기기 접근 검증",
    );
    expect(checklist).toContain(
      "같은 조건의 개인 계정이면 closed test에 12명이 14일 연속 opt-in한 뒤 production access 신청",
    );
    expect(checklist).toContain("16 KB");
  });
});
