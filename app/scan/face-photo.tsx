import { Dab } from "@/app/components/drawn-face";
import { SPOTS, type Spot } from "@/lib/face-map";
import { t } from "@/lib/i18n/core";
import type { SkinReads } from "@/lib/skin";
import type { FaceShot } from "./face-shot";

/** Half the height of a pin: the word alone, or with the dab over it. */
const half = (spot: Spot, point: Spot | null) => (spot === point ? 52 : 18);

/** Where the photo starts behind its frame, which is lower on a short screen: a little more
 *  goes from under the chin than from over the forehead, no pin is cut, and where the three
 *  cannot all fit, today's point does. In units of the frame; the photo is 4/3 as high as wide. */
function pulledUp(at: FaceShot["at"], point: Spot | null): string {
  const y = (spot: Spot) => `${((at[spot].y * 4) / 3).toFixed(2)}cqw`;
  const lowest = (spot: Spot) => `100cqh - ${half(spot, point)}px - ${y(spot)}`;
  const forehead = `${half("oil", point)}px - ${y("oil")}`;
  const cheeks = `${lowest("redness")}, ${lowest("pores")}`;
  const usual = "(100cqh - 400cqw / 3) * 0.3";
  return point === null || point === "oil" ? `min(0px, max(${forehead}, min(${cheeks}, ${usual})))` : `min(0px, ${cheeks}, max(${forehead}, ${usual}))`;
}

/** The two cheeks of a small face are closer than two of these words are long. */
const APART: Record<Spot, number> = { oil: 0, redness: -5, pores: 5 };

/** The photo that was just read, with each reading written where it was taken and a dab of
 *  texture on today's point. */
export function FacePhoto({ face, reads, point }: { face: FaceShot; reads: SkinReads; point: Spot | null }) {
  return (
    <figure data-testid="face-photo" style={{ position: "relative", containerType: "size", height: "min(108vw, 47svh, 520px)", margin: "-18px calc(var(--gutter) * -1) 18px", overflow: "hidden", background: "var(--surface-tint)" }}>
      <div style={{ position: "absolute", insetInline: 0, top: pulledUp(face.at, point), aspectRatio: "3 / 4" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={face.src} alt={t("방금 찍은 사진")} width={720} height={960} style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
        {/* The table under the photo says the same in words. */}
        {SPOTS.map((spot, i) => (
          <div key={spot} aria-hidden style={{ position: "absolute", left: `clamp(62px, ${face.at[spot].x + (spot === point ? 0 : APART[spot])}%, 100% - 62px)`, top: `max(${half(spot, point)}px, ${face.at[spot].y}%)`, width: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 7, translate: "0 -50%", animation: `aru-press .5s cubic-bezier(.2,.7,.2,1) ${0.15 + i * 0.12}s both` }}>
            {spot === point && <Dab spot={spot} size={60} style={{ boxShadow: "0 0 0 3px var(--paper)" }} />}
            <span style={{ padding: "4px 9px", borderRadius: 8, background: spot === point ? "var(--ink)" : "var(--paper)", color: spot === point ? "var(--paper)" : "var(--ink)", fontSize: 13, fontWeight: 700, lineHeight: 1.35, whiteSpace: "nowrap" }}>{t(reads[spot].value)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
