import type { LabeledSample } from "@/lib/labels";
import { buildSignals, canCompare } from "@/lib/skin";
import { FEATURE_NAMES, FEATURE_VERSION } from "./features";

/** Photos within this long of each other are one visit. */
export const VISIT_MS = 12 * 60 * 60 * 1000;

/**
 * Whether a kept answer carries a photo ARU's own model can read. One rule for the board on
 * /pilot, the loop and a partner's report (ml/scan-model), so nobody is sent home on a count
 * the report does not share.
 */
export function usable({ features, meta }: Pick<LabeledSample, "features" | "meta">): boolean {
  const inputs = meta?.scanInputs;
  // A row made before an input was added is shorter and still counts; the readers fill it in.
  if (inputs?.version !== FEATURE_VERSION || inputs.row.length > FEATURE_NAMES.length) return false;
  // What a row does not say about its photo counts against it.
  return canCompare(buildSignals({ tzoneSpecular: 0, cheekClipped: 1, cheekSamples: 0, tzoneSamples: 0, ...features }));
}

/** Each person's photos of the visit that is still going on. */
export function photosOfVisit(samples: LabeledSample[], now: number): Map<string, { taken: number; usable: number }> {
  const visits = new Map<string, { taken: number; usable: number }>();
  for (const sample of samples) {
    const person = sample.meta?.participantId;
    if (!person || sample.ts > now || now - sample.ts > VISIT_MS) continue;
    const visit = visits.get(person) ?? { taken: 0, usable: 0 };
    visits.set(person, { taken: visit.taken + 1, usable: visit.usable + (usable(sample) ? 1 : 0) });
  }
  return visits;
}
