import { expect, test, type Page } from "@playwright/test";
import { tIn } from "@/lib/i18n/server";
import { buildReportTrust } from "@/lib/report-trust";
import type { SkinReads } from "@/lib/skin";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { openReportTab } from "./support/quiz";

/**
 * /report's heading spoke for a reading the report had set aside.
 *
 * On the first step the h1 was the reading's headline whenever a reading existed. A
 * capture recommended for a retake (one failed signal, here a dark 조명) is not used for
 * the picks (shouldApplyScan), so the trust card says 사진은 참고만 했어요 and the
 * routine is the plain survey one, while the heading still read "오늘은 진정 루틴이
 * 먼저예요" over a routine with no calming step. The heading and the line under it now
 * follow the same flag the trust card does. Found by the cycle 119 bug hunt.
 *
 * 2026-12 redesign: the h1 is the visitor's texture type, and a usable reading moves the
 * type instead of writing the heading. These answers alone are 이슬; the same answers and
 * this reading (T-zone matte, cheeks clearly red) are 거품. So the heading still says
 * whether the reading was used, and the note under the axes, the camera section, the basis
 * sentence and the routine have to say the same.
 */

const SURVEY = { type: "지성", concerns: [], budget: 30000, avoid: [], category: "토너" };
const TYPE_FROM_ANSWERS = tIn("ko", TEXTURE_COPY.dew.name);
const TYPE_WITH_READING = tIn("ko", TEXTURE_COPY.foam.name);

const CAMERA_NOTE = tIn("ko", "윤기와 반응에는 카메라에서 본 내용도 조금 반영했어요.");
const CAMERA_BASIS = tIn("ko", "카메라에서 확인한 {signals}도 함께 참고했어요.", { signals: tIn("ko", "볼 붉은기") });
const FROM_THE_PHOTO = tIn("ko", "사진에서 보이는 특징을 보고 고른 화장품 추천이에요. 의료 진단이 아니에요.");
const CALM_WASH = tIn("ko", "미지근한 물로 부드럽게 씻기");

type Capture = { confidence: number; retakeRecommended: boolean; redness?: number };

function reads({ confidence, retakeRecommended, redness = 2 }: Capture): SkinReads {
  return {
    oil: { value: "유분 적정", level: 0, calm: true },
    pores: { value: "결 매끈", level: 0, calm: true },
    redness: { value: redness ? "붉은기 뚜렷" : "붉은기 적음", level: redness, calm: !redness },
    overall: { value: "진정 관리 필요", level: 2, calm: false },
    headline: "오늘은 진정 루틴이 먼저예요",
    narrative: "볼의 붉은기가 눈에 띄어요.",
    confidence,
    confidenceLabel: confidence < 0.6 ? "낮음" : "보통",
    retakeRecommended,
    retakeReasons: [],
    signals: [{ label: "조명", ok: !retakeRecommended, detail: "조명" }],
    source: "roi-calibrated",
  } as unknown as SkinReads;
}

async function open(page: Page, capture: Capture) {
  await page.addInitScript(
    ({ survey, reads, scan }) => {
      localStorage.setItem("aru.lang", "ko");
      sessionStorage.setItem("gyeol_survey", JSON.stringify(survey));
      sessionStorage.setItem("gyeol_reads", JSON.stringify(reads));
      sessionStorage.setItem("gyeol_scan", JSON.stringify(scan));
    },
    { survey: SURVEY, reads: reads(capture), scan: { oil: 0, redness: 2, pores: 0, ...capture, source: "roi-calibrated" } },
  );
  await page.goto("/report");
}

const heading = (page: Page) => page.getByTestId("type-reveal").getByRole("heading", { level: 1 });

for (const [why, capture] of [
  ["a retake was recommended", { confidence: 0.55, retakeRecommended: true }],
  ["its confidence was too low", { confidence: 0.5, retakeRecommended: false }],
] as const) {
  test(`a reading set aside because ${why} changes nothing the report says`, async ({ page }) => {
    await open(page, capture);
    await expect(heading(page)).toHaveText(TYPE_FROM_ANSWERS);
    // The reading is on the screen, under the sentence that says it was not used.
    await expect(page.getByTestId("camera-reading")).toContainText(buildReportTrust(reads(capture), false).body);
    await expect(page.getByText(CAMERA_NOTE)).toHaveCount(0);

    await openReportTab(page, 1);
    await expect(page.getByTestId("product-card").first()).toBeVisible();
    await expect(page.getByText(CAMERA_BASIS)).toHaveCount(0);

    await openReportTab(page, 2);
    await expect(page.locator("main ol li").first()).toBeVisible();
    await expect(page.getByText(CALM_WASH)).toHaveCount(0);
  });
}

// /scan and /survey had just said that the answers lead, and the products were the same as without it.
test("a good photo in which nothing stands out is not said to have shaped the products", async ({ page }) => {
  const capture = { confidence: 0.82, retakeRecommended: false, redness: 0 };
  await open(page, capture);
  await expect(page.getByTestId("camera-reading")).toContainText(buildReportTrust(reads(capture), false).body);
  await expect(page.getByText(FROM_THE_PHOTO)).toHaveCount(0);
});

test("a reading the picks used moves the type, and every part of the report says so", async ({ page }) => {
  const capture = { confidence: 0.82, retakeRecommended: false };
  await open(page, capture);
  await expect(heading(page)).toHaveText(TYPE_WITH_READING);
  await expect(page.getByTestId("camera-reading")).toContainText(buildReportTrust(reads(capture), true).body);
  await expect(page.getByText(FROM_THE_PHOTO)).toBeVisible();
  await expect(page.getByText(CAMERA_NOTE)).toBeVisible();

  await openReportTab(page, 1);
  await expect(page.getByText(CAMERA_BASIS)).toBeVisible();

  await openReportTab(page, 2);
  await expect(page.getByText(CALM_WASH)).toBeVisible();
});
