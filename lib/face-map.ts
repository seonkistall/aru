/**
 * The three things the camera reads, where on the face it reads them, and which one to start
 * with today. One colour and texture stands for each of them on every screen, from the drawn
 * face on the landing page to the products.
 */
import type { IngredientRole } from "./ingredients";
import { scanSignalConcerns, type ScanReads } from "./recommend";
import type { Concern } from "./skus";
import type { TextureKey } from "./texture-type";

export type Spot = "oil" | "redness" | "pores";

export const SPOTS: Spot[] = ["oil", "redness", "pores"];

/** `first` says which ingredients are looked at first and `role` is what they are in the catalogue. */
export const SPOT: Record<Spot, { place: string; label: string; concern: Concern; first: string; role: IngredientRole; texture: TextureKey }> = {
  oil: { place: "이마와 코", label: "유분", concern: "유분", first: "유분이 많이 보이면 피지밸런스 성분을 먼저 봐요.", role: "피지밸런스", texture: "watergel" },
  redness: { place: "양볼", label: "붉은기", concern: "붉은기", first: "붉은기가 보이면 진정 성분을 먼저 봐요.", role: "진정", texture: "cream" },
  pores: { place: "양볼", label: "모공/결", concern: "모공", first: "결이 보이면 결케어 성분을 먼저 봐요.", role: "결케어", texture: "jelly" },
};

/** The strongest of the readings that move the picks. Redness leads between equals, as it does
 *  in the headline above the point (`headlineFor`). Null when the photo flags nothing or is not
 *  good enough to act on, so no screen can point at a place the picks did not use. */
export function todaysPoint(scan: ScanReads): Spot | null {
  const flagged = scanSignalConcerns(scan);
  if (!scan) return null;
  return (["redness", "oil", "pores"] as const).filter((spot) => flagged.includes(SPOT[spot].concern)).reduce<Spot | null>((best, spot) => (best && scan[best] >= scan[spot] ? best : spot), null);
}
