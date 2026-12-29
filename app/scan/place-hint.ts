import { captureLight, scanFeatures, type FeatureFrame } from "@/lib/scan-model/features";
import { sameLight, type CaptureLight, type ScanMemoryEntry } from "@/lib/scan-memory";
import { tzoneGlares } from "@/lib/skin";
import type { Landmark } from "./types";

/**
 * What would make this photo a poor one to compare, said while it can still be changed.
 *
 * The comparison under the result refuses photos from another place or distance, and until now
 * the person heard of it only after the shutter. The same goes for a forehead or nose that
 * shines too much for the reading above it. None of these stops a photo: the reading does not
 * need the same place, and somebody whose skin shines in any light has to get through.
 */
export type PlaceHint = "turned" | "shine" | "nearer" | "farther" | "light";

export const PLACE_HINT_TEXT: Record<PlaceHint, string> = {
  turned: "고개가 옆으로 돌아갔어요. 화면을 정면으로 봐 주세요.",
  shine: "빛 반사가 강해요. 직접 조명을 피하고 다시 확인해 주세요.",
  nearer: "지난번보다 멀어요. 조금 가까이 오면 평소와 비교할 수 있어요.",
  farther: "지난번보다 가까워요. 조금 물러나면 평소와 비교할 수 있어요.",
  light: "지난번과 빛이 달라요. 찍던 자리에서 찍으면 평소와 비교할 수 있어요.",
};

/** How far the nose tip may sit from the middle of the ears, in face widths. On MediaPipe's own
 *  face mesh this is a head turned 14 degrees at 30 cm and 18 at 70 cm. */
const TURNED = 0.25;
/** The same three months the comparison looks back over (lib/scan-memory.ts). */
const RECENT_MS = 90 * 24 * 60 * 60 * 1000;
/** Tall enough for the smallest face the gate lets through to be read, and no taller. */
export const HINT_FRAME = 720;

/** The light of the photos today's will be held against. Earlier photos of the same day are left
 *  in: whoever is retaking one stands where they stood. */
export function keptLights(log: ScanMemoryEntry[], now: number): CaptureLight[] {
  return log.filter(({ ts }) => ts <= now && now - ts <= RECENT_MS).map(({ row }) => captureLight(row)).filter(({ cell, warmth }) => Number.isFinite(cell) && Number.isFinite(warmth));
}

export function turnedHead(landmarks: readonly Landmark[], width: number, height: number): boolean {
  const [ear, otherEar, tip] = [landmarks[234], landmarks[454], landmarks[4]];
  if (!ear || !otherEar || !tip) return false;
  const face = Math.hypot((ear.x - otherEar.x) * width, (ear.y - otherEar.y) * height);
  return face > 0 && (Math.abs(tip.x - (ear.x + otherEar.x) / 2) * width) / face > TURNED;
}

/**
 * @param frame a scaled-down copy of the live picture
 * @param scale how many times wider the photo itself will be
 */
export function placeHint(frame: FeatureFrame, landmarks: readonly Landmark[], kept: CaptureLight[], scale: number): PlaceHint | null {
  // Shine comes last: on some skin it is always there, and would hide the others for good.
  return whereabouts(frame, landmarks, kept, scale) ?? (tzoneGlares(frame, [...landmarks]) ? "shine" : null);
}

function whereabouts(frame: FeatureFrame, landmarks: readonly Landmark[], kept: CaptureLight[], scale: number): PlaceHint | null {
  if (turnedHead(landmarks, frame.width, frame.height)) return "turned";
  if (!kept.length) return null;
  const row = scanFeatures(frame, landmarks);
  if (!row) return null;
  const live = captureLight(row);
  const cell = live.cell + Math.log(scale);
  // Grain, and the lines glasses draw, do not survive the scaling down. The photo itself is
  // checked for them.
  const matches = (one: CaptureLight, distance: number) => sameLight({ ...live, cell: distance, noise: one.noise, lines: undefined }, one);
  if (kept.some((one) => matches(one, cell))) return null;
  const inThisLight = kept.filter((one) => matches(one, one.cell));
  if (!inThisLight.length) return "light";
  return cell < inThisLight[inThisLight.length - 1].cell ? "nearer" : "farther";
}
