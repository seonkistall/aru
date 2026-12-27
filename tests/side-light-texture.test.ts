import { describe, expect, it } from "vitest";
import { analyzeSkin, ATTR_THRESHOLDS } from "@/lib/skin";

/**
 * The pores axis is the spread of cheek brightness. It was read over both cheeks as one
 * patch, so a window at one side, which makes one cheek brighter than the other, counted as
 * texture. Three separate synthetic rigs reached "결 뚜렷" on smooth skin that way with every
 * capture signal ok (docs/scan-model.md). Each cheek is now measured on its own.
 */
const W = 200;
const H = 200;
const TZONE = [9, 8, 107, 336, 151, 10, 67, 297, 1, 4, 5, 195, 197];
const LEFT = [50, 101, 118, 117, 116, 205, 36];
const RIGHT = [280, 330, 347, 346, 345, 425, 266];
const SKIN = [172, 140, 128];

/** The same skin everywhere, `amp` of texture, and the right half `ratio` times as bright. */
function capture({ ratio, amp, tone = 1 }: { ratio: number; amp: number; tone?: number }) {
  const data = new Uint8ClampedArray(W * H * 4);
  let state = 7;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      const texture = 1 + amp * (2 * ((state >>> 8) / 16777216) - 1);
      // The two sides move apart around the same middle, so the face is as bright as before.
      const light = y < 100 ? 1 : (x < W / 2 ? 2 / (1 + ratio) : (2 * ratio) / (1 + ratio));
      for (let c = 0; c < 3; c += 1) data[(y * W + x) * 4 + c] = Math.round(SKIN[c] * tone * texture * light);
      data[(y * W + x) * 4 + 3] = 255;
    }
  }
  const points = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  for (const i of TZONE) points[i] = { x: 0.5, y: 0.3, z: 0 };
  for (const i of LEFT) points[i] = { x: 0.25, y: 0.7, z: 0 };
  for (const i of RIGHT) points[i] = { x: 0.75, y: 0.7, z: 0 };
  const reads = analyzeSkin({ data, width: W, height: H } as unknown as ImageData, points);
  if (!reads) throw new Error("no reading");
  return reads;
}

describe("light from one side is not skin texture", () => {
  it("keeps smooth skin smooth however far apart the two cheeks are lit", () => {
    const even = capture({ ratio: 1, amp: 0.04 });
    expect(even.pores.level).toBe(0);
    for (const ratio of [1.1, 1.24, 1.39, 1.6]) {
      const lit = capture({ ratio, amp: 0.04 });
      // Not refused, so whatever it says is what the person sees.
      expect(lit.retakeRecommended, `ratio ${ratio}`).toBe(false);
      expect(lit.pores.level, `ratio ${ratio}, cov ${lit.raw.cov.toFixed(4)}`).toBe(0);
    }
  });

  it("reads the same texture the same way in even light and in side light", () => {
    for (const amp of [0.1, 0.2, 0.3]) {
      const even = capture({ ratio: 1, amp }).raw.cov;
      const lit = capture({ ratio: 1.5, amp }).raw.cov;
      expect(lit / even, `amp ${amp}`).toBeGreaterThan(0.95);
      expect(lit / even, `amp ${amp}`).toBeLessThan(1.05);
    }
  });

  it("still tells smooth skin from textured skin", () => {
    expect(capture({ ratio: 1.39, amp: 0.3 }).pores.level).toBeGreaterThan(0);
    expect(capture({ ratio: 1.39, amp: 0.3 }).raw.cov).toBeGreaterThan(ATTR_THRESHOLDS.pores[0]);
  });
});
