import { ofPartner } from "./pilot";

/** A partner's study compares numbers, so its people's faces are not kept, not even on this
 *  device. The pictures would also fill the storage the answers need after a few dozen people. */
export function shouldKeepLearningCrop({ datasetConsent, participantId }: { datasetConsent: boolean; participantId?: string }): boolean {
  return datasetConsent && !ofPartner(participantId);
}

export function shouldShowFeedback({
  hasReads,
  staffMode,
  datasetConsent,
}: {
  hasReads: boolean;
  staffMode: boolean;
  datasetConsent: boolean;
}): boolean {
  return hasReads && (staffMode || datasetConsent);
}
