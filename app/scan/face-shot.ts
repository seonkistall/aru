import type { Spot } from "@/lib/face-map";
import { coverCropFractions } from "@/lib/scan-geometry";
import { computeGuideZones } from "./guide";
import type { Landmark, ZoneRect } from "./types";

/** The photo as the person saw it, mirrored and cut to the frame, and where on it each reading
 *  was taken, in percent. For the result screen only: it lives in the page's memory, is written
 *  to no store and goes when the screen does. */
export type FaceShot = { src: string; at: Record<Spot, { x: number; y: number }> };

export function faceShot(src: HTMLCanvasElement, landmarks: Landmark[]): FaceShot | null {
  const zones = computeGuideZones(landmarks, src.width, src.height);
  const out = document.createElement("canvas");
  out.width = 720;
  out.height = 960;
  const ctx = out.getContext("2d");
  if (!zones || !ctx) return null;
  const { fx, fy } = coverCropFractions(src.width, src.height);
  ctx.translate(out.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, ((1 - fx) / 2) * src.width, ((1 - fy) / 2) * src.height, fx * src.width, fy * src.height, 0, 0, out.width, out.height);
  const inside = ({ left, top, width, height }: ZoneRect, down: number) => ({ x: left + width / 2, y: top + height * down });
  return {
    src: out.toDataURL("image/jpeg", 0.88),
    // The T-zone box runs from the hairline to the tip of the nose; its dab goes on the forehead.
    at: { oil: inside(zones.tzone, 0.24), redness: inside(zones.leftCheek, 0.5), pores: inside(zones.rightCheek, 0.5) },
  };
}
