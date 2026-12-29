import { describe, expect, it } from "vitest";
import { analyzeSkin, SAMPLING_LANDMARKS, sampleRegion } from "@/lib/skin";
import { loadMesh, randomScene, renderScene, samePerson } from "../ml/scan-model/render.mjs";

/**
 * Hair over the forehead used to be read as skin: the same person in the same light heard
 * "less oil" and "more redness" for wearing a fringe, and both feed the recommendation.
 */

const mesh = loadMesh();
type Frame = ImageData & { landmarks: { x: number; y: number }[] };

/** One person facing the camera, with hair down to `line` (5 is the brows) or none. The drawn head
 *  ends at the top row of points, so those three are moved onto its skin, where a real one has them. */
function photo(person: number, line: number | null): Frame {
  const scene = { ...samePerson(randomScene(person, "taught"), randomScene(person * 10 + 1, "taught")), yaw: 0, pitch: 0, roll: 0, shadow: null };
  const frame = renderScene(mesh, { ...scene, hair: [0.03, 0.025, 0.015], fringe: line === null ? null : { line, gaps: 0 } }, { shot: 0 }) as unknown as Frame;
  const landmarks = [...frame.landmarks];
  for (const top of [10, 67, 297]) landmarks[top] = { x: landmarks[top].x + (landmarks[151].x - landmarks[top].x) * 0.15, y: landmarks[top].y + (landmarks[151].y - landmarks[top].y) * 0.3 };
  return Object.assign(frame, { landmarks });
}
const read = (frame: Frame) => analyzeSkin(frame, frame.landmarks)!;

describe("a fringe over the forehead", () => {
  const people = [3, 5, 8, 13].map((person) => ({ bare: read(photo(person, null)), fringe: read(photo(person, 6.6)) }));

  it("leaves the oil and redness readings where they were without it", () => {
    for (const { bare, fringe } of people) {
      expect(Math.abs(fringe.raw.shine - bare.raw.shine)).toBeLessThan(0.05);
      expect(Math.abs(fringe.raw.relRedness - bare.raw.relRedness)).toBeLessThan(0.01);
    }
  });

  it("does not make an even face look uneven", () => {
    for (const { bare, fringe } of people) expect(Math.abs(fringe.raw.toneSpread - bare.raw.toneSpread)).toBeLessThan(0.05);
  });

  it("lets the nose speak when it covers the whole forehead, without calling the face too small", () => {
    const covered = read(photo(3, 4.4));
    expect(covered.raw.tzoneSamples).toBeGreaterThanOrEqual(500);
    expect(covered.raw.tzoneL).toBeGreaterThan(covered.raw.cheekL * 0.7);
  });

  it("reads a bare forehead at exactly the points it always did", () => {
    const frame = photo(5, null);
    const all = sampleRegion(frame.data, frame.width, frame.height, frame.landmarks, SAMPLING_LANDMARKS.tzone)!;
    expect(read(frame).raw.tzoneL).toBe(0.299 * all.meanR + 0.587 * all.meanG + 0.114 * all.meanB);
  });
});
