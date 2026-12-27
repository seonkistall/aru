import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMeasurement } from "@/app/use-measurement";
import { USAGE_SENDING_KEY } from "@/lib/device-data";

/** What /privacy, /log and the home page are told, and when they are told again. */
const hook = vi.hoisted(() => ({ values: [] as unknown[], at: 0, mounted: false, onReturn: undefined as undefined | (() => void) }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = hook.at++;
    if (!(i in hook.values)) hook.values[i] = initial;
    return [hook.values[i], (next: unknown) => void (hook.values[i] = next)];
  },
  useEffect: (run: () => void) => {
    if (hook.mounted) return;
    hook.mounted = true;
    run();
  },
}));
vi.mock("@/app/use-on-return", () => ({ useOnReturn: (read: () => void) => void (hook.onReturn = read) }));
vi.mock("@/lib/measurement-facts", () => import("./helpers/sample-measurement-facts"));

const flag = process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
const zone = process.env.TZ;
const data = new Map<string, string>();
beforeEach(() => {
  process.env.NEXT_PUBLIC_FUNNEL_FLUSH = "on";
  process.env.TZ = "Asia/Seoul";
  Object.assign(hook, { values: [], at: 0, mounted: false });
  data.clear();
  const storage = { getItem: (key: string) => data.get(key) ?? null };
  vi.stubGlobal("window", { localStorage: storage });
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const [key, value] of [["NEXT_PUBLIC_FUNNEL_FLUSH", flag], ["TZ", zone]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const Probe = () => {
  hook.at = 0;
  const { phase, off, held, read } = useMeasurement();
  return { state: { phase, off, held }, read };
};

it("knows nothing on the first paint, reads the device after it, and reads again when the tab comes back", () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2025-01-07T23:00:00+09:00") });
  expect(Probe().state).toEqual({ phase: "off", off: false, held: false });
  expect(Probe().state).toEqual({ phase: "announced", off: false, held: false });

  // Left open past midnight, and switched off in another tab meanwhile.
  vi.setSystemTime(Date.parse("2025-01-08T08:00:00+09:00"));
  data.set(USAGE_SENDING_KEY, "off");
  expect(Probe().state.phase).toBe("announced");
  hook.onReturn!();
  expect(Probe().state).toEqual({ phase: "on", off: true, held: true });

  // The switch on this page asks for the same.
  data.delete(USAGE_SENDING_KEY);
  Probe().read();
  expect(Probe().state).toEqual({ phase: "on", off: false, held: true });
});
