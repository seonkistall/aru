import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { FunnelFlush } from "@/app/components/funnel-flush";

/** "ARU를 열 때, 다른 탭이나 앱으로 넘어갈 때, 닫을 때" on /privacy is this component. */
const flush = vi.hoisted(() => vi.fn(async () => ({ outcome: "empty", attempted: 0 })));
vi.mock("@/lib/funnel-flush", () => ({ flushFunnelEvents: flush }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useRef: (current: unknown) => ({ current }),
  useEffect: (run: () => void) => run(),
}));
afterEach(() => vi.unstubAllGlobals());

it("sends when ARU is opened and when it leaves the screen, and not when it comes back", async () => {
  const listeners: Record<string, () => void> = {};
  const page = { visibilityState: "visible", addEventListener: (name: string, run: () => void) => void (listeners[name] = run) };
  vi.stubGlobal("document", page);
  const turn = async (state: string) => {
    page.visibilityState = state;
    listeners.visibilitychange();
    await new Promise((done) => setTimeout(done));
    return flush.mock.calls.length;
  };
  FunnelFlush();
  await new Promise((done) => setTimeout(done));
  expect(flush).toHaveBeenCalledTimes(1);
  expect(await turn("hidden")).toBe(2);
  expect(await turn("visible")).toBe(2);
  expect(await turn("hidden")).toBe(3);
});

it("is mounted on every page", () => {
  expect(readFileSync(resolve(import.meta.dirname, "../app/layout.tsx"), "utf8")).toContain("<FunnelFlush />");
});
