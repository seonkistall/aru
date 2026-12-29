import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

describe("scan orchestration seams", () => {
  it("keeps the page focused on UI orchestration", () => {
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(page.split(/\r?\n/).length).toBeLessThan(800);
    expect(page).not.toContain("FilesetResolver");
  });

  it("delegates landmarker creation and cleanup to useLandmarker", () => {
    const hookPath = resolve(root, "app/scan/use-landmarker.ts");
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(existsSync(hookPath)).toBe(true);
    expect(page).toContain("useLandmarker");
    expect(page).not.toContain("createVideoLandmarker");
    expect(page).not.toContain("landmarkerRef.current?.close");

    const hook = readFileSync(hookPath, "utf8");
    expect(hook).toContain('createVideoLandmarker("GPU")');
    expect(hook).toContain('createVideoLandmarker("CPU")');
    expect(hook).toContain("landmarker.close");
  });

  it("delegates the live quality sampling loop to useQualityLoop", () => {
    const hookPath = resolve(root, "app/scan/use-quality-loop.ts");
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(existsSync(hookPath)).toBe(true);
    expect(page).toContain("useQualityLoop");
    expect(page).not.toContain("const measureQuality");
    expect(page).not.toContain("qualityTimerRef");
  });

  it("delegates the verified capture and persistence flow to useCaptureAnalysis", () => {
    const hookPath = resolve(root, "app/scan/use-capture-analysis.ts");
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(existsSync(hookPath)).toBe(true);
    expect(page).toContain("useCaptureAnalysis");
    expect(page).not.toContain("async function capture()");
  });

  // A partner's participant takes two photos in a row; a product between them, with a shop
  // link, is not part of the study (docs/poc/README.md). Nor is a face left on a phone that
  // the next person is handed.
  it("shows a study's participant no product and leaves no face on the screen", () => {
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(page).toContain("{point && !leftOut && !staffMode && <TodaysPoint ");
    expect(page.match(/<TodaysPoint /g)).toHaveLength(1);
    expect(page.match(/<ResultCard /g)).toHaveLength(1);
    expect(page).toContain("face={staffMode ? null : face}");
  });

  // The main button after a study's photo opened the consumer questions, and it stood above the
  // question about that photo, whose answer a study cannot do without.
  it("sends a study on to the next photo, after the question about this one", () => {
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    const result = page.slice(page.indexOf('{phase === "result" && reads && ('));
    const next = result.indexOf("{staffMode && !askFirst && (");
    expect(next).toBeGreaterThan(result.indexOf("<Feedback "));
    expect(result.slice(next)).toMatch(/className="btn btn-ink" onClick=\{reset\}>\{t\("다시 찍기"\)\}[\s\S]*\{!partnerStudy && \(\s*<Link /);
    expect(result).toMatch(/\{!staffMode && <div className="stack"[\s\S]*href="\/report"[\s\S]*href="\/survey"[\s\S]*<\/div>\}/);
  });

  // Answers given in another tab since this one was opened may name an ingredient to avoid.
  // /report takes the later ones (tests/resume-last-result.test.ts), so the product under the
  // photo has to go by them too.
  it("picks the product under the photo by the answers /report will use", () => {
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");
    expect(page).toContain("return latestResult()?.survey ?? null;");
    expect(page).not.toContain("loadLastResult");
  });

  it("cancels interrupted Safari capture sessions before offering an explicit restart", () => {
    const hook = readFileSync(resolve(root, "app/scan/use-capture-analysis.ts"), "utf8");
    const page = readFileSync(resolve(root, "app/scan/page.tsx"), "utf8");

    expect(hook).toContain("cancelCapture");
    expect(hook).toContain("return { capture, cancelCapture }");
    expect(hook).toContain("useEffect(() => () => cancelCapture(), [cancelCapture]);");
    expect(page).toContain("watchCameraStream");
    expect(page).toContain("cancelCapture();");
    expect(page).toContain('"interrupted"');
    expect(page).toContain("visibilitychange");
    expect(page).toContain("pagehide");
    expect(page).toContain("autoPlay");
    expect(page).toContain("playsInline");
    expect(page).toContain("muted");
  });
});
