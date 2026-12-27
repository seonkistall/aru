import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { t } from "@/lib/i18n/core";
import { pushScanHistory } from "@/lib/scan-history";
import { rememberScan } from "@/lib/scan-memory";
import { addShelfItem, saveSkinLog } from "@/lib/skin-log";
import { getCheckins, recordCheckin, recordProductUse, removeProductUse } from "@/lib/store";

/**
 * What /privacy counts and what its buttons take away.
 *
 * Deleting the weekly log and shelf left the check-in answers about those products behind,
 * where no screen could show, count or delete them short of "delete everything". The numbers
 * kept from each photo had no button at all. And a page left open went on showing the counts
 * it was opened with: a 0 kept its button from working while another tab had saved a week.
 * Found by the cycle 129 investigation. The hook runtime is the one from
 * tests/privacy-delete-focus.test.ts.
 */

const rt = vi.hoisted(() => {
  const state = {
    slots: [] as unknown[],
    cursor: 0,
    effects: [] as Array<() => void>,
    dirty: false,
  };
  function useState<T>(init: T | (() => T)) {
    const i = state.cursor++;
    if (!(i in state.slots)) state.slots[i] = { value: typeof init === "function" ? (init as () => T)() : init };
    const slot = state.slots[i] as { value: T };
    const set = (next: T | ((prev: T) => T)) => {
      const value = typeof next === "function" ? (next as (prev: T) => T)(slot.value) : next;
      if (Object.is(value, slot.value)) return;
      slot.value = value;
      state.dirty = true;
    };
    return [slot.value, set] as const;
  }
  function useRef<T>(init: T) {
    const i = state.cursor++;
    if (!(i in state.slots)) state.slots[i] = { current: init };
    return state.slots[i] as { current: T };
  }
  function useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
    const i = state.cursor++;
    const prev = state.slots[i] as { deps?: readonly unknown[] } | undefined;
    const changed =
      !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, k) => !Object.is(d, prev.deps![k]));
    state.slots[i] = { deps };
    if (changed) state.effects.push(() => void fn());
  }
  return { state, useState, useRef, useEffect };
});

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  return { ...real, useState: rt.useState, useRef: rt.useRef, useEffect: rt.useEffect };
});

// The page subscribes to the language through context; there is no provider here.
vi.mock("@/lib/i18n", async () => {
  const core = await import("@/lib/i18n/core");
  return { t: core.t, useLanguage: () => ({}) };
});

type Element = { type: unknown; props: Record<string, unknown> };

function isElement(value: unknown): value is Element {
  return typeof value === "object" && value !== null && "type" in value && "props" in value;
}

function textOf(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textOf).join("");
  if (isElement(value)) return [value.props.children].flat(Infinity).map(textOf).join("");
  return "";
}

function* hostElements(value: unknown): Generator<Element> {
  if (Array.isArray(value)) {
    for (const item of value) yield* hostElements(item);
    return;
  }
  if (!isElement(value)) return;
  if (typeof value.type === "string") yield value;
  for (const child of [value.props.children].flat(Infinity)) yield* hostElements(child);
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

let Page: () => unknown;
let tree: unknown;

function render() {
  for (let pass = 0; pass < 20; pass++) {
    rt.state.cursor = 0;
    rt.state.dirty = false;
    rt.state.effects = [];
    tree = Page();
    for (const effect of rt.state.effects) effect();
    if (!rt.state.dirty) return;
  }
  throw new Error("the page kept re-rendering");
}

function* componentElements(value: unknown): Generator<Element> {
  if (Array.isArray(value)) {
    for (const item of value) yield* componentElements(item);
    return;
  }
  if (!isElement(value)) return;
  if (typeof value.type === "function") yield value;
  for (const child of [value.props.children].flat(Infinity)) yield* componentElements(child);
}

const listeners = new Map<string, () => void>();

/** The tab comes back to the screen. */
function comeBack() {
  listeners.get("pageshow")!();
  render();
}

function button(label: string) {
  const found = [...componentElements(tree)].find((el) => typeof el.props.onClear === "function" && textOf(el) === t(label));
  expect(found, `no "${label}" button on the page`).toBeTruthy();
  return { empty: found!.props.empty, press: () => ((found!.props.onClear as () => void)(), render()) };
}

const says = (sentence: string, values: Record<string, number>) => textOf(tree).includes(t(sentence, values));
const WEEKLY = "저장된 주간 기록은 {weeks}주, 화장대에 있는 제품은 {items}개, 체크인 답변은 {checkins}개예요.";
const SCANS = "비교용 숫자는 {compared}회분, 촬영 기록은 {scanned}개가 저장돼 있어요. 지워도 내 결과에 들어간 마지막 촬영은 남아요.";

beforeEach(async () => {
  const [local, session] = [memoryStorage(), memoryStorage()];
  listeners.clear();
  vi.stubGlobal("window", { localStorage: local, sessionStorage: session, addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn), removeEventListener() {} });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("sessionStorage", session);
  rt.state.slots = [];
  Page = (await import("@/app/privacy/page")).default as () => unknown;
});

afterEach(() => vi.unstubAllGlobals());

const saveWeek = () => saveSkinLog({ ts: Date.now(), base: "dew", shine: 1, thirst: 0, quick: 0 });
const answer = (sku_id: string) => recordCheckin({ sku_id, week: 2, satisfaction: 1, trouble: true, repurchase: false });

describe("/privacy", () => {
  it("takes the check-in answers with the weekly log and shelf, and counts them first", async () => {
    saveWeek();
    addShelfItem("Toner", Date.now());
    await recordProductUse({ sku_id: "cr3", name: "Cream" });
    await answer("cr3");
    sessionStorage.setItem(DEVICE_DATA_KEY.checkinDraft, "{}");
    render();
    expect(says(WEEKLY, { weeks: 1, items: 2, checkins: 1 })).toBe(true);
    button("주간 기록과 화장대 지우기").press();
    expect(says(WEEKLY, { weeks: 0, items: 0, checkins: 0 })).toBe(true);
    expect(await getCheckins()).toEqual([]);
    expect(sessionStorage.getItem(DEVICE_DATA_KEY.checkinDraft)).toBeNull();
  });

  it.each(["null", "{}", "5", '"abc"', "{"])("opens with its delete buttons and counts none when the consent record is %s", (damaged) => {
    localStorage.setItem(DEVICE_DATA_KEY.consentEvents, damaged);
    render();
    expect(textOf(tree)).toContain(t("이 기기의 ARU 데이터 모두 지우기"));
    expect(textOf(tree)).toContain("동의 이벤트 0개가");
    expect(textOf(tree)).not.toContain("undefined");
  });

  it("still offers the button when only answers are left", async () => {
    await answer("cr3");
    render();
    expect(button("주간 기록과 화장대 지우기").empty).toBe(false);
  });

  it("counts and deletes what each photo left, and keeps the saved result", () => {
    localStorage.setItem(DEVICE_DATA_KEY.lastResult, "kept");
    rememberScan({ ts: 1, version: "v", row: [0] });
    pushScanHistory({ oil: 1, redness: 0, pores: 0, confidence: 0.9, ts: 1 });
    render();
    expect(says(SCANS, { compared: 1, scanned: 1 })).toBe(true);
    button("촬영 기록 지우기").press();
    expect(says(SCANS, { compared: 0, scanned: 0 })).toBe(true);
    expect(localStorage.getItem(DEVICE_DATA_KEY.lastResult)).toBe("kept");
  });

  it("takes the photo out of the tab too, when no result was made with it", () => {
    sessionStorage.setItem(DEVICE_DATA_KEY.scan, "{}");
    sessionStorage.setItem(DEVICE_DATA_KEY.reads, "{}");
    pushScanHistory({ oil: 1, redness: 0, pores: 0, confidence: 0.9, ts: 1 });
    render();
    button("촬영 기록 지우기").press();
    expect([DEVICE_DATA_KEY.scan, DEVICE_DATA_KEY.reads].map((key) => sessionStorage.getItem(key))).toEqual([null, null]);
  });

  it("puts the photo inside the saved result back in place of a later one", () => {
    const reading = (ts: number) => ({ oil: 1, redness: 0, pores: 0, confidence: 0.9, ts });
    const survey = { type: "지성", concerns: [], category: "토너", budget: 25000, avoid: [], at: 1 };
    const tabAfter = (saved: object | null) => {
      localStorage.setItem(DEVICE_DATA_KEY.lastResult, JSON.stringify({ survey, scan: saved, reads: null, ts: 1 }));
      sessionStorage.setItem(DEVICE_DATA_KEY.scan, JSON.stringify(reading(9)));
      pushScanHistory(reading(9));
      render();
      button("촬영 기록 지우기").press();
      return JSON.parse(sessionStorage.getItem(DEVICE_DATA_KEY.scan) ?? "null") as { ts: number } | null;
    };
    expect(tabAfter(reading(2))?.ts).toBe(2);
    expect(tabAfter(null)).toBeNull();
  });

  it("leaves the photo a result in this tab was made with", () => {
    sessionStorage.setItem(DEVICE_DATA_KEY.survey, "{}");
    sessionStorage.setItem(DEVICE_DATA_KEY.scan, "{}");
    pushScanHistory({ oil: 1, redness: 0, pores: 0, confidence: 0.9, ts: 1 });
    render();
    button("촬영 기록 지우기").press();
    expect(sessionStorage.getItem(DEVICE_DATA_KEY.scan)).toBe("{}");
  });

  it("reads the counts again when the tab comes back", () => {
    render();
    expect(button("주간 기록과 화장대 지우기").empty).toBe(true);
    saveWeek();
    comeBack();
    expect(button("주간 기록과 화장대 지우기").empty).toBe(false);
  });

  it("stops saying everything is deleted once something new is kept", () => {
    const press = (label: string) => {
      const found = [...hostElements(tree)].find((el) => el.type === "button" && textOf(el) === t(label));
      (found!.props.onClick as () => void)();
      render();
    };
    const DONE = t("이 기기에 저장된 ARU 데이터를 모두 지웠어요.");
    render();
    press("이 기기의 ARU 데이터 모두 지우기");
    press("모두 지우기");
    comeBack();
    expect(textOf(tree)).toContain(DONE);
    saveWeek();
    comeBack();
    expect(textOf(tree)).not.toContain(DONE);
    expect(textOf(tree)).toContain(t("이 기기의 ARU 데이터 모두 지우기"));
  });
});

describe("taking one product off the shelf", () => {
  it("takes its answers, and leaves the ones about another product", async () => {
    await answer("cr3");
    await answer("su2");
    expect(removeProductUse("cr3")).toBe(true);
    expect((await getCheckins()).map((row) => row.sku_id)).toEqual(["su2"]);
  });
});
