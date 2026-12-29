import { SPOT, SPOTS, type Spot } from "@/lib/face-map";
import { t } from "@/lib/i18n/core";
import { TextureImage, texBg } from "./texture-image";

/* Lines of MediaPipe's canonical face mesh (ml/scan-model/canonical_face_model.obj, Apache 2.0),
   the one the camera fits to a real face, smoothed and drawn 100 wide. The hair, the band that
   holds it back, the lips and the shoulders are added by hand. */
const OVAL =
  "M0 38.1C.1 39.9.3 45.3.5 49 .7 52.7.9 56.3 1.3 60.1 1.7 64 2.2 68 3 72 3.9 76 5.2 80.7 6.6 84.3 8 87.9 9.9 91 11.6 93.5 13.4 96.1 15.1 97.8 17.2 99.7 19.2 101.6 21.7 103.5 23.7 105 25.7 106.4 27.4 107.4 29.3 108.5 31.2 109.5 33 110.5 35.1 111.3 37.2 112.1 39.2 112.9 41.7 113.4 44.1 113.8 47.2 114.1 50 114.1 52.8 114.1 55.9 113.8 58.3 113.4 60.8 112.9 62.8 112.1 64.9 111.3 67 110.5 68.8 109.5 70.7 108.5 72.6 107.4 74.3 106.4 76.3 105 78.3 103.5 80.8 101.6 82.8 99.7 84.9 97.8 86.6 96.1 88.4 93.5 90.1 91 92 87.9 93.4 84.3 94.8 80.7 96.1 76 97 72 97.8 68 98.3 64 98.7 60.1 99.1 56.3 99.3 52.7 99.5 49 99.7 45.3 99.9 39.9 100 38.1";
const BROWS = "M13.1 25.9C13.8 25.3 15.9 23.3 17.8 22.3 19.7 21.4 21.9 20.7 24.3 20.4 26.7 20 29.4 20.3 32.2 20.4 35 20.5 39.5 20.9 41 21M86.9 25.9C86.2 25.3 84.1 23.3 82.2 22.3 80.3 21.4 78.1 20.7 75.7 20.4 73.3 20 70.6 20.3 67.8 20.4 65 20.5 60.5 20.9 59 21";
const LIDS = "M21.3 36.1C23 37.5 26 38.5 29.5 38.5 33 38.5 36 37.7 38 36.7M78.7 36.1C77 37.5 74 38.5 70.5 38.5 67 38.5 64 37.7 62 36.7";
const LASHES = "M23.4 37.4l-2.2 2.3M28 38.6l-1 2.8M33.4 38.3l.6 2.8M76.6 37.4l2.2 2.3M72 38.6l1 2.8M66.6 38.3l-.6 2.8";
const BODY = "M30 104c1 14-1 23-8 28-9 6-31 8-41 24h138c-10-16-32-18-41-24-7-5-9-14-8-28z";
const BODY_LINES = "M30 104c1 14-1 23-8 28-9 6-31 8-41 24M70 104c-1 14 1 23 8 28 9 6 31 8 41 24";

const VIEW = { x: -45, y: -54, w: 190, h: 210 };
/** The middle of the points the camera samples for each reading, in the drawing's own units. */
const AT: Record<Spot, [number, number]> = { oil: [50, 9], redness: [21, 57], pores: [79, 57] };

const TAP = "clamp(var(--tap-min), 24%, 56px)";

/** A dab of the texture that stands for one reading. */
export function Dab({ spot, size, style }: { spot: Spot; size: number | string; style?: React.CSSProperties }) {
  return (
    <span aria-hidden style={{ display: "block", flexShrink: 0, width: size, aspectRatio: "1", borderRadius: "50%", overflow: "hidden", background: texBg(SPOT[spot].texture), border: "1.5px solid var(--ink)", ...style }}>
      <TextureImage k={SPOT[spot].texture} small eager style={{ height: "100%", objectFit: "cover", transform: "scale(1.12)" }} />
    </span>
  );
}

/**
 * A face with its hair held back and a dab on each place the camera reads.
 *
 * Places on a face, the same ones as on the photo, so they do not turn round with the page in
 * Arabic: hence the `dir`. It fills the height it is given. With `onPick` the dabs are
 * buttons; without it they are part of the picture, and `lit` leaves only those that were seen.
 */
export function DrawnFace({ lit = SPOTS, shown, onPick }: { lit?: Spot[]; shown?: Spot; onPick?: (spot: Spot) => void }) {
  return (
    <div dir="ltr" style={{ position: "relative", height: "100%", aspectRatio: `${VIEW.w} / ${VIEW.h}`, marginInline: "auto" }}>
      <svg aria-hidden viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} style={{ display: "block", width: "100%", height: "100%" }} fill="none" stroke="var(--ink)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <path d="M50-50c11 0 18 7 18 16s-7 15-18 15-18-6-18-15 7-16 18-16z" fill="var(--ink)" />
        <path d="M-7 50C-14 2 8-29 50-29s64 31 57 79c-2 8-5 9-7 8H0c-3 1-6 0-7-8z" fill="var(--ink)" />
        <g fill="#fff">
          <path d={BODY} stroke="none" style={SKIN} />
          <path d={BODY_LINES} fill="none" />
          <path d="M1 44c-5-4-9 0-8 7s5 15 10 14M99 44c5-4 9 0 8 7s-5 15-10 14" style={SKIN} />
          <path d={`${OVAL}C100 10 82-9 50-9S0 10 0 38.1Z`} style={SKIN} />
        </g>
        <path d="M-1.5 34C2 8 20-8 50-8s48 16 51.5 42c1-5 1-13-1-19C94-9 74-21 50-21S6-9-.5 15c-2 6-2 14-1 19z" fill="#fff" />
        <path d={`${BROWS}${LIDS}`} strokeWidth={1.7} />
        <path d={LASHES} strokeWidth={1.2} />
        <path d="M44.5 62.6c-1.8 2-.6 4 2 3.6 1.4.9 5.6.9 7 0 2.6.4 3.8-1.6 2-3.6" />
        <path d="M38.5 78.5C44 84.5 56 84.5 61.5 78.5M46 88.5c2.5 1.2 5.5 1.2 8 0" />
      </svg>
      {lit.map((spot) => {
        // In step with the drawing, so the dabs never meet or cover the eyes; a button keeps its 44px around one.
        const place: React.CSSProperties = { position: "absolute", width: onPick ? TAP : "21%", left: `${((AT[spot][0] - VIEW.x) / VIEW.w) * 100}%`, top: `${((AT[spot][1] - VIEW.y) / VIEW.h) * 100}%`, transform: "translate(-50%, -50%)" };
        const ring: React.CSSProperties = spot === shown ? { boxShadow: "0 0 0 3px var(--paper), 0 0 0 5px var(--ink)" } : {};
        return onPick ? (
          <button key={spot} type="button" aria-pressed={spot === shown} aria-label={`${t(SPOT[spot].place)}, ${t(SPOT[spot].label)}`} onClick={() => onPick(spot)} style={{ ...place, padding: `calc((${TAP} - 18%) / 2)`, border: 0, borderRadius: "50%", background: texBg(SPOT[spot].texture), backgroundClip: "content-box", cursor: "pointer" }}>
            <Dab spot={spot} size="100%" style={ring} />
          </button>
        ) : (
          <span key={spot} aria-hidden style={place}>
            <Dab spot={spot} size="100%" style={ring} />
          </span>
        );
      })}
    </div>
  );
}

/** A light tint of the block behind it. Where color-mix is not known it falls back to the white of the group. */
const SKIN: React.CSSProperties = { fill: "color-mix(in srgb, var(--block, var(--paper)) 32%, #fff)" };
