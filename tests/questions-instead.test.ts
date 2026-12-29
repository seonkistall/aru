import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * The way on for a camera that cannot take a photo (app/scan/without-camera.tsx).
 *
 * It was tied to each reading, so one good reading between bad ones took it away and put the
 * photo button in its place, under a finger on its way to the link, and the 15 seconds began
 * again. A browser test cannot do this: its camera shows no face, so no reading is ever good.
 *
 * A slot-based stand-in for useState, as in tests/result-card-timestamp.test.ts.
 */
const runtime = vi.hoisted(() => ({ slots: [] as unknown[], index: 0 }));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: unknown) => {
    const slot = runtime.index++;
    if (!(slot in runtime.slots)) runtime.slots[slot] = initial;
    return [runtime.slots[slot], (value: unknown) => void (runtime.slots[slot] = value)];
  },
  useEffect: (effect: () => void) => {
    const slot = runtime.index++;
    if (!(slot in runtime.slots)) runtime.slots[slot] = effect() ?? true;
  },
}));

const { QuestionsInstead } = await import("@/app/scan/without-camera");

/** Twice, as React does when a render sets state. */
const shows = (blocked: boolean) => {
  let link: unknown;
  for (let i = 0; i < 2; i++) {
    runtime.index = 0;
    link = QuestionsInstead({ blocked });
  }
  return Boolean(link);
};

beforeEach(() => {
  runtime.slots = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it("comes after 15 seconds, while no photo can be taken", () => {
  expect(shows(true)).toBe(false);
  vi.advanceTimersByTime(14_900);
  expect(shows(true)).toBe(false);
  vi.advanceTimersByTime(200);
  expect(shows(false)).toBe(false);
  expect(shows(true)).toBe(true);
});

it("stays through a good reading", () => {
  shows(true);
  vi.advanceTimersByTime(15_100);
  expect(shows(true)).toBe(true);
  expect(shows(false)).toBe(true);
});
