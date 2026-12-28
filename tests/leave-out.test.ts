import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { getCropSamples, saveCropSample } from "@/lib/crops";
import { getLabels, saveLabel } from "@/lib/labels";
import { leaveOut, photoTaken, setAside, type Taken } from "@/lib/leave-out";
import { getScanHistory, pushScanHistory } from "@/lib/scan-history";
import { getScanMemory, rememberScan } from "@/lib/scan-memory";
import { sessionGet, sessionSet } from "@/lib/session-store";

/**
 * "다른 사람을 찍었어요". A partner who tried the phone once stayed in the owner's comparison,
 * scan strip and saved result, and nothing on screen could take that photo out. Found by the
 * cycle 129 investigation.
 */

function memory() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const sample = (ts: number) => ({ ts, features: {} as never, labels: { oil: 0, redness: 0, pores: 0 }, source: "confirmed" as const });

function scan(ts: number, oil: number, last: Taken | null = null, again = false) {
  const taken = photoTaken(last, ts, again);
  sessionSet(DEVICE_DATA_KEY.scan, JSON.stringify({ oil, ts }));
  sessionSet(DEVICE_DATA_KEY.reads, JSON.stringify({ oil }));
  pushScanHistory({ oil, redness: 0, pores: 0, confidence: 0.9, ts });
  rememberScan({ ts, version: "v", row: [oil] });
  return taken;
}

const kept = () => ({
  memory: getScanMemory().map((entry) => entry.ts),
  history: getScanHistory().map((entry) => entry.ts),
  answers: getLabels().map((row) => row.ts),
  crops: getCropSamples().map((row) => row.ts),
  scan: sessionGet(DEVICE_DATA_KEY.scan),
  reads: sessionGet(DEVICE_DATA_KEY.reads),
});

describe("a photo of somebody else", () => {
  beforeEach(() => {
    const [local, session] = [memory(), memory()];
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("of the owner in other make-up leaves the comparison alone, and can come back", () => {
    scan(1, 1);
    const { ts } = scan(2, 2);
    const before = kept();
    const back = setAside(ts);
    expect(kept()).toEqual({ ...before, memory: [1] });
    back();
    expect(kept()).toEqual(before);
  });

  it("leaves everything as it was before the photo, the owner's reading included", () => {
    scan(1, 1);
    const owner = kept();
    const taken = scan(2, 0);
    const both = kept();
    const undo = leaveOut(taken);
    expect(kept()).toEqual(owner);
    undo();
    expect(kept()).toEqual(both);
  });

  it("leaves no reading behind when the tab held none", () => {
    leaveOut(scan(1, 2));
    expect(kept()).toEqual({ memory: [], history: [], answers: [], crops: [], scan: null, reads: null });
  });

  it("takes the photo that had to be retaken along with the one after it", () => {
    scan(1, 1);
    const owner = kept();
    // The app asked for the second one again; the third is the same face, better lit.
    const taken = scan(3, 0, scan(2, 2, null, true));
    const all = kept();
    const undo = leaveOut(taken);
    expect(kept()).toEqual(owner);
    undo();
    expect(kept()).toEqual(all);
  });

  it("keeps two good photos apart: the first of them may be the owner's", () => {
    const first = scan(1, 1);
    const owner = kept();
    leaveOut(scan(2, 0, first));
    expect(kept()).toEqual(owner);
  });

  it("takes the answer and the picture kept for research, and gives them back", () => {
    scan(1, 1);
    saveLabel(sample(1));
    saveCropSample({ ...sample(1), image: "a" });
    const owner = kept();
    const taken = scan(2, 0);
    saveLabel(sample(2));
    saveCropSample({ ...sample(2), image: "b" });
    const both = kept();
    const undo = leaveOut(taken);
    expect(kept()).toEqual(owner);
    undo();
    expect(kept()).toEqual(both);
  });

  it("does not stop at a damaged row", () => {
    localStorage.setItem(DEVICE_DATA_KEY.labels, JSON.stringify([null, sample(2)]));
    leaveOut(scan(2, 0));
    expect(localStorage.getItem(DEVICE_DATA_KEY.labels)).toBe("[null]");
  });
});
