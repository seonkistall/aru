import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageSection } from "@/app/privacy/usage-section";
import { USAGE_SENDING_KEY } from "@/lib/device-data";
import { t } from "@/lib/i18n/core";
import { measurementNotice } from "@/lib/measurement";

/** The switch on /privacy: what pressing it stores, and what it says when that fails. */
const state = vi.hoisted(() => ({ refused: false }));
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  return { ...real, useEffect: () => {}, useState: () => [state.refused, (next: boolean) => void (state.refused = next)] };
});
vi.mock("@/lib/measurement-facts", () => import("./helpers/sample-measurement-facts"));

type Node = { type: unknown; props: Record<string, unknown> };
function find(value: unknown, match: (node: Node) => boolean): Node | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = find(item, match);
      if (hit) return hit;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null || !("props" in value)) return undefined;
  const node = value as Node;
  return match(node) ? node : find(node.props.children, match);
}

const flag = process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
let data: Map<string, string>;
let full: boolean;
let reads: number;
beforeEach(() => {
  process.env.NEXT_PUBLIC_FUNNEL_FLUSH = "on";
  state.refused = false;
  full = false;
  reads = 0;
  data = new Map();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("quota");
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
  vi.stubGlobal("window", { localStorage: storage });
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (flag === undefined) delete process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
  else process.env.NEXT_PUBLIC_FUNNEL_FLUSH = flag;
});

const render = (off: boolean) => UsageSection({ notice: measurementNotice()!, off, onSwitch: () => void reads++ });
const toggle = (off: boolean) => {
  const input = find(render(off), (node) => node.props.role === "switch")!;
  expect(input.props.checked).toBe(!off);
  (input.props.onChange as (event: unknown) => void)({ target: { checked: off } });
};
const alert = (off: boolean) => find(render(off), (node) => node.props.role === "alert");

describe("the usage record switch", () => {
  it("stores the choice both ways and has the page read it back", () => {
    toggle(false);
    expect(data.get(USAGE_SENDING_KEY)).toBe("off");
    expect(reads).toBe(1);
    toggle(true);
    expect(data.has(USAGE_SENDING_KEY)).toBe(false);
    expect(reads).toBe(2);
    expect(alert(false)).toBeUndefined();
  });

  it("says the choice was not saved, and stops saying so once it is", () => {
    full = true;
    toggle(false);
    expect(alert(false)?.props.children).toBe(t("설정을 저장하지 못했어요. 브라우저 저장공간 권한을 확인한 뒤 다시 시도해 주세요."));
    full = false;
    toggle(false);
    expect(alert(true)).toBeUndefined();
  });

  it("carries its label, so it can be pressed by its words and read out", () => {
    const label = find(render(false), (node) => node.type === "label")!;
    expect(find(label, (node) => node.props.role === "switch")).toBeDefined();
    expect([label.props.children].flat()).toContain(t("이용 기록 보내기"));
  });
});
