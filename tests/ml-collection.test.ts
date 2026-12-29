import { describe, expect, it } from "vitest";
import { shouldKeepLearningCrop, shouldShowFeedback } from "@/lib/ml-collection";

describe("ML collection gating", () => {
  it("keeps a learning crop whenever the user granted learning consent", () => {
    expect(shouldKeepLearningCrop({ datasetConsent: true })).toBe(true);
    expect(shouldKeepLearningCrop({ datasetConsent: false })).toBe(false);
    expect(shouldKeepLearningCrop({ datasetConsent: true, participantId: "P001" })).toBe(true);
  });

  it("never keeps the face of somebody in a partner's study, whatever they agreed to", () => {
    for (const participantId of ["P101", "P999"]) expect(shouldKeepLearningCrop({ datasetConsent: true, participantId })).toBe(false);
  });

  it("shows feedback for research staff or consented learning sessions after a scan result", () => {
    expect(shouldShowFeedback({ hasReads: true, staffMode: true, datasetConsent: false })).toBe(true);
    expect(shouldShowFeedback({ hasReads: true, staffMode: false, datasetConsent: true })).toBe(true);
    expect(shouldShowFeedback({ hasReads: false, staffMode: true, datasetConsent: true })).toBe(false);
  });
});
