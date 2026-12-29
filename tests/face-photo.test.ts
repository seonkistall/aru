import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FacePhoto } from "@/app/scan/face-photo";
import type { FaceShot } from "@/app/scan/face-shot";
import { SPOTS, type Spot } from "@/lib/face-map";
import type { SkinReads } from "@/lib/skin";

// The frame on the result screen is min(108vw, 47svh, 520px) high and the photo in it 4/3 as
// high as it is wide. Pulled up by a fixed share of what does not fit, the dab on the forehead
// was cut in half on an iPhone with the browser's bars showing (390x664).
const SCREENS = [[320, 568], [360, 640], [375, 553], [390, 664], [390, 844], [430, 932], [820, 1180]] as const;
const ON_ITS_SIDE = [844, 390] as const;

/** Where the pins are on a face, in percent of the photo. */
const IN_THE_GUIDE = { oil: { x: 50, y: 16.6 }, redness: { x: 32, y: 47 }, pores: { x: 68, y: 47 } };
const FAR_AND_TO_ONE_SIDE = { oil: { x: 76, y: 29.5 }, redness: { x: 62, y: 46 }, pores: { x: 90, y: 46 } };
const AS_CLOSE_AS_IT_GETS = { oil: { x: 50, y: 6 }, redness: { x: 28, y: 48 }, pores: { x: 72, y: 48 } };
const POINTS: (Spot | null)[] = [null, ...SPOTS];
const reads = { oil: { value: "유분 약간" }, redness: { value: "붉은기 약간" }, pores: { value: "결 매끈" } } as SkinReads;

/** The drawn screen, with its lengths worked out as a browser would. */
function layout([vw, vh]: readonly [number, number], at: FaceShot["at"], point: Spot | null) {
  const [wide, high] = [Math.min(vw, 560), Math.min(vw * 1.08, vh * 0.47, 520)];
  const tall = (wide * 4) / 3;
  const px = (css: string, whole: number) =>
    Number(new Function(`const clamp = (a, b, c) => Math.max(a, Math.min(b, c)), { min, max } = Math; return ${css.replace(/([\d.]+)(px|cqw|cqh|%)/g, (_, n, unit) => `(${n} * ${{ px: 1, cqw: wide / 100, cqh: high / 100, "%": whole / 100 }[unit as "px"]})`)}`)());
  const html = renderToStaticMarkup(createElement(FacePhoto, { face: { src: "data:,", at }, reads, point }));
  const [photo, ...pins] = [...html.matchAll(/(?:;left:([^;]+))?;top:([^;]+);/g)].map(([, left, top]) => ({ left, top }));
  const top = px(photo.top, 0);
  return {
    top,
    last: top + tall - high,
    pins: SPOTS.map((spot, i) => {
      const half = spot === point ? 50 : 14;
      const middle = top + px(pins[i].top, tall);
      return { spot, x: px(pins[i].left, wide), wide, over: middle - half, under: high - middle - half };
    }),
  };
}

const cut = ({ spot, x, wide, over, under }: ReturnType<typeof layout>["pins"][number]) => (over < 0 || under < 0 || x < 60 || x > wide - 60 ? [`${spot} at ${x.toFixed(0)}, ${over.toFixed(0)} over, ${under.toFixed(0)} under`] : []);

describe("the photo behind its frame", () => {
  it("keeps every pin inside it on a phone held upright", () => {
    for (const screen of SCREENS) for (const at of [IN_THE_GUIDE, FAR_AND_TO_ONE_SIDE]) for (const point of POINTS) {
      expect(layout(screen, at, point).pins.flatMap(cut), `${screen.join("x")}, point ${point}`).toEqual([]);
    }
  });

  it("keeps today's point where the three cannot all fit", () => {
    for (const screen of [...SCREENS, ON_ITS_SIDE]) for (const at of [IN_THE_GUIDE, FAR_AND_TO_ONE_SIDE, AS_CLOSE_AS_IT_GETS]) for (const point of SPOTS) {
      expect(layout(screen, at, point).pins.filter(({ spot }) => spot === point).flatMap(cut), screen.join("x")).toEqual([]);
    }
  });

  it("never leaves a strip without the photo", () => {
    for (const screen of [...SCREENS, ON_ITS_SIDE]) for (const at of [IN_THE_GUIDE, FAR_AND_TO_ONE_SIDE, AS_CLOSE_AS_IT_GETS]) for (const point of POINTS) {
      const { top, last } = layout(screen, at, point);
      expect(top).toBeLessThanOrEqual(0);
      expect(last).toBeGreaterThanOrEqual(0);
    }
  });
});
