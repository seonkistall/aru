import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AR } from "@/lib/i18n/ar";
import { EN } from "@/lib/i18n/en";
import { JA } from "@/lib/i18n/ja";
import { ZH } from "@/lib/i18n/zh";

/**
 * What the consumer copy has to say and what it may not. It deliberately does not freeze
 * ordinary wording: only the sentences someone relies on to decide (what happens to a
 * photo, what is optional, who is paid, that this is no diagnosis) are held here, each on
 * the screen where the decision is made and in every language.
 */
const root = resolve(import.meta.dirname, "..");
const source = (path: string) => readFileSync(resolve(root, path), "utf8");

function consumerSource(dir = resolve(root, "app")): string {
  return readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      if (["ops", "pilot", "eval", "api"].includes(entry.name)) return "";
      const path = resolve(dir, entry.name);
      if (entry.isDirectory()) return consumerSource(path);
      return /\.tsx?$/.test(entry.name) ? readFileSync(path, "utf8") : "";
    })
    .join("\n");
}

/** `sentence` is rendered by one of `files` and exists in all four dictionaries. */
function says(files: string[], sentences: string[]) {
  const text = files.map(source).join("\n");
  for (const sentence of sentences) {
    expect(text, files.join(", ")).toContain(`"${sentence}"`);
    for (const [lang, dict] of Object.entries({ EN, JA, ZH, AR })) expect(dict[sentence], `${lang}: ${sentence}`).toBeTruthy();
  }
}

describe("ARU consumer product copy", () => {
  it("says before the first tap that neither an account nor a photo is needed, and that this is no diagnosis", () => {
    says(["app/page.tsx"], [
      "질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요.",
      "카메라 촬영은 선택이에요",
      "사진은 기기에서 확인하고, 동의 없이 저장하지 않아요.",
      "ARU는 화장품 고르기를 돕는 앱이에요. 피부 질환을 진단하지 않아요.",
    ]);
  });

  it("keeps a way past the camera, and says what the photo is used for, on the camera screen", () => {
    says(["app/scan/page.tsx"], [
      "카메라 없이 질문 5개로 시작하기",
      "사진은 이 기기에서 확인해요. 동의 없이 보내거나 저장하지 않아요.",
      "조명, 각도, 메이크업에 따라 달라질 수 있는 참고용 분석이에요. 피부 질환을 진단하지 않아요.",
    ]);
    says(["app/scan/info-sheet.tsx", "app/scan/scan-controls.tsx"], [
      "사진은 기기에서 먼저 확인해요. 사진 전송과 저장은 선택한 경우에만 진행됩니다.",
      "기본 촬영은 이 기기에서 처리해요.",
      "더 자세한 분석을 원할 때만 외부 AI 사용을 선택할 수 있어요.",
      "연구용 저장은 파일럿 참여자에게만 별도로 안내해요.",
    ]);
  });

  it("explains the picks, their limits and where the money comes from next to them", () => {
    says(["app/report/page.tsx", "app/components/product-card.tsx", "app/components/commerce-disclosure.tsx", "lib/report-trust.ts"], [
      "피부 타입({type}), 고민({concerns}), 가격대({budget})를 보고 골랐어요. 한 종류에 최대 세 개만 보여드려요.",
      "사진이 충분히 선명하지 않아서 내 답변을 중심으로 정리했어요. 밝은 곳에서 정면으로 다시 촬영하면 피부 특징을 더 선명하게 확인할 수 있어요.",
      "화장품을 고를 때 참고하는 취향 분류예요. 피부 질환을 진단하지 않아요.",
      "사진에서 보이는 특징을 보고 고른 화장품 추천이에요. 의료 진단이 아니에요.",
      "현재 가격, 옵션, 전성분은 판매처에서 다시 확인해 주세요.",
      "판매처로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.",
      "판매처로 이동하는 제휴 링크예요. 구매가 이뤄지면 ARU가 수수료를 받아요. 가격은 달라지지 않아요.",
    ]);
  });

  it("sends a lasting skin problem to a clinic instead of to a product", () => {
    says(["app/care/page.tsx"], [
      "이 분석은 미용 참고용이에요. 통증·급격한 변화·지속되는 트러블이 있다면 앱보다 전문 진료를 먼저 받아보세요.",
      "시술이나 처방 판단은 앱이 아니라 병원 상담에서 결정해야 해요.",
    ]);
  });

  it("says the weekly log stays in the browser and proves nothing about a product", () => {
    says(["app/log/page.tsx"], [
      "기록은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.",
      "내가 남긴 기록을 센 숫자예요. 제품 때문인지는 알 수 없어요.",
    ]);
  });

  it("asks for the reminder address with its purpose, its schedule and a way out", () => {
    says(["app/components/reengage-optin.tsx"], [
      "2주와 4주 뒤에 한 번씩 이메일로 가볍게 알려드릴게요. 원할 때 언제든 그만 받을 수 있어요.",
      "이메일로 알림 받기",
    ]);
    says(["app/unsubscribe/unsubscribe-form.tsx"], [
      "이메일 알림을 그만 받을까요?",
      "2주·4주 루틴 확인 메일을 중단해요.",
      "이메일 알림 해지하기",
      "이메일 알림을 해지했어요. 이제 2주·4주 알림을 보내지 않을게요.",
      "이 링크는 사용할 수 없거나 유효 기간이 지났어요.",
    ]);
  });

  it("uses progressive privacy copy without internal words", () => {
    says(["app/privacy/page.tsx"], [
      "사진과 데이터는 이렇게 사용해요",
      "기본 촬영은 기기에서 처리하고, 필요한 기능만 직접 선택할 수 있어요.",
      "기본 촬영에서는 원본 사진을 외부로 보내거나 저장하지 않아요.",
      "AI 분석, 연구용 저장과 이메일 알림은 각각 따로 선택할 수 있어요.",
      "AI 분석을 선택한 촬영에서만 얼굴 부분 이미지가 Google Gemini 또는 OpenAI로 전송되며, 현재 추천을 만드는 데 사용돼요.",
      "이 기기의 ARU 데이터 모두 지우기",
      "촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림과 연구 서버 데이터는 포함되지 않아요.",
      "의료 진단이나 치료를 제공하지 않아요. 피부가 불편하거나 변화가 오래 이어지면 전문가와 상담해 주세요.",
    ]);
    const visible = ["app/privacy/page.tsx", "app/scan/info-sheet.tsx", "app/scan/scan-controls.tsx"]
      .flatMap((path) => [...source(path).matchAll(/\bt\("([^"]+)"/g)])
      .map((match) => match[1]);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.filter((message) => /크롭|crop|분석 API/.test(message))).toEqual([]);
  });

  it("keeps retired promises off every consumer screen and out of the reminder email", () => {
    const text = `${consumerSource()}\n${source("lib/reengage.ts")}\n${source("lib/recommend.ts")}`;
    for (const phrase of [
      // Old marketing lines.
      "4만원짜리 실패는 그만",
      "너한테 맞는 최대 셋",
      "솔직하게 골라드려요",
      "No more ₩40,000 mistakes",
      // Things the product does not do: feedback does not train the picks, and opening a
      // shop is not a purchase.
      "다음 추천을 더 정확하게",
      "다음 추천이 더 정확해져요",
      "다음 스캔에 더 정확히 반영할게요",
      "Your feedback makes the next recommendation more accurate",
      "次回のおすすめがより正確になります",
      "下次推荐更准确",
      "구매 완료",
      // Social proof nobody has measured.
      "만 명이",
      "실시간 인기",
      "베스트셀러",
    ]) {
      expect(text, phrase).not.toContain(phrase);
    }
  });
});
