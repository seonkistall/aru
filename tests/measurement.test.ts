import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushFunnelEvents } from "@/lib/funnel-flush";
import { measurementNotice, measurementPhase, missingFacts, NOTICE_DAYS, usageRecordsHeld } from "@/lib/measurement";
import { MEASUREMENT_FACTS } from "./helpers/sample-measurement-facts";

const facts = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/measurement-facts", () => ({
  get MEASUREMENT_FACTS() {
    return facts.current;
  },
}));

const root = resolve(import.meta.dirname, "..");
const seoul = (at: string) => Date.parse(`${at}+09:00`);
const flag = process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
const zone = process.env.TZ;

beforeEach(() => {
  process.env.TZ = "Asia/Seoul";
  facts.current = { ...MEASUREMENT_FACTS };
  process.env.NEXT_PUBLIC_FUNNEL_FLUSH = "on";
});
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
  if (flag === undefined) delete process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
  else process.env.NEXT_PUBLIC_FUNNEL_FLUSH = flag;
});

describe("what ships", () => {
  // Every value is printed on /privacy as a fact, and only the owner has them.
  it("has every fact blank, so the switch alone starts nothing", async () => {
    const shipped = await vi.importActual<typeof import("@/lib/measurement-facts")>("@/lib/measurement-facts");
    facts.current = shipped.MEASUREMENT_FACTS;
    expect(Object.values(facts.current).filter((value) => value !== null)).toEqual([]);
    expect(missingFacts().sort()).toEqual(Object.keys(MEASUREMENT_FACTS).sort());
    expect(measurementNotice()).toBeNull();
    expect(measurementPhase()).toBe("off");
  });

  it("switches measurement on in no config file", () => {
    for (const file of ["next.config.ts", "vercel.json", "package.json", ".env.local.example", "playwright.mobile.config.ts", "scripts/smoke.mjs"]) {
      let source = "";
      try {
        source = readFileSync(resolve(root, file), "utf8");
      } catch {
        continue;
      }
      expect(source, file).not.toMatch(/^(?!\s*(#|\/\/|\*)).*NEXT_PUBLIC_FUNNEL_FLUSH["']?\s*[=:]\s*["']?on/m);
    }
  });

  // /privacy says where the functions run; without this Vercel picks Washington, D.C.
  it("runs the server functions in Seoul", () => {
    expect(JSON.parse(readFileSync(resolve(root, "vercel.json"), "utf8")).regions).toEqual(["icn1"]);
  });
});

describe("when measurement is off, announced and on", () => {
  it("follows the two dates, at midnight in Korea", () => {
    expect(measurementPhase(seoul("2024-12-31T23:59:59"))).toBe("off");
    expect(measurementPhase(seoul("2025-01-01T00:00:00"))).toBe("announced");
    expect(measurementPhase(seoul("2025-01-07T23:59:59"))).toBe("announced");
    expect(measurementPhase(seoul("2025-01-08T00:00:00"))).toBe("on");
    expect(measurementPhase(seoul("2030-01-01T00:00:00"))).toBe("on");
  });

  // "Only records made from January 8 on are sent", read by somebody whose calendar is behind
  // Korea's: at Korean midnight it is still the 7th in New York.
  it("waits for the date to begin where the visitor is too", async () => {
    const sentAt = async (now: number, ts = now) =>
      (await flushFunnelEvents({
        now,
        events: [{ id: "one", kind: "home_viewed", visitorId: "v", sessionId: "s", ts }],
        fetchImpl: (async () => new Response("{}", { status: 202 })) as unknown as typeof fetch,
      })).outcome;
    for (const [tz, start] of [
      ["America/New_York", "2025-01-08T00:00:00-05:00"],
      ["Asia/Dubai", "2025-01-08T00:00:00+04:00"],
      ["Asia/Seoul", "2025-01-08T00:00:00+09:00"],
      // East of Korea the date has begun already, and Korea's own midnight decides.
      ["Pacific/Auckland", "2025-01-08T00:00:00+09:00"],
    ]) {
      process.env.TZ = tz;
      const at = Date.parse(start);
      expect([measurementPhase(at - 1), measurementPhase(at)], tz).toEqual(["announced", "on"]);
      expect([await sentAt(at - 1), await sentAt(at), await sentAt(at, at - 1)], tz).toEqual(["disabled", "sent", "empty"]);
      // The server runs in UTC and must not turn Korean records away until 9 in the morning.
      expect(measurementNotice()?.startsAt, tz).toBe(seoul("2025-01-08T00:00:00"));
    }
  });

  // Switched off again, the rows stay until the daily job reaches them, and /privacy says so.
  it("knows that records may still be held after the switch is taken away", () => {
    const start = seoul("2025-01-08T00:00:00");
    delete process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
    expect([usageRecordsHeld(start - 1), usageRecordsHeld(start)]).toEqual([false, true]);
    facts.current = { ...MEASUREMENT_FACTS, operator: null };
    expect(usageRecordsHeld(start)).toBe(false);
  });

  it("is off while the switch is, whatever the dates say", () => {
    for (const value of ["", "off", "true", "1"]) {
      process.env.NEXT_PUBLIC_FUNNEL_FLUSH = value;
      expect(measurementNotice(), value).toBeNull();
      expect(measurementPhase(seoul("2030-01-01T00:00:00")), value).toBe("off");
    }
  });

  it("is off while any one fact is blank, and names it", () => {
    for (const name of Object.keys(MEASUREMENT_FACTS)) {
      for (const blank of [null, Array.isArray(MEASUREMENT_FACTS[name as keyof typeof MEASUREMENT_FACTS]) ? [] : ""]) {
        facts.current = { ...MEASUREMENT_FACTS, [name]: blank };
        expect(missingFacts(), name).toContain(name);
        expect(measurementNotice(), name).toBeNull();
      }
    }
  });

  it("does not start before people have had the notice for a week", () => {
    expect(NOTICE_DAYS).toBe(7);
    facts.current = { ...MEASUREMENT_FACTS, effectiveDate: "2025-01-07" };
    expect(missingFacts()).toEqual(["effectiveDate"]);
    expect(measurementPhase(seoul("2030-01-01T00:00:00"))).toBe("off");
  });

  it("refuses a date that does not exist", () => {
    for (const bad of ["2025-02-30", "2025-13-01", "2025-1-8", "8 Jan 2025", "2025-01-08T00:00:00Z"]) {
      facts.current = { ...MEASUREMENT_FACTS, effectiveDate: bad };
      expect(missingFacts(), bad).toEqual(["effectiveDate"]);
      facts.current = { ...MEASUREMENT_FACTS, noticeDate: bad };
      expect(missingFacts(), bad).toContain("noticeDate");
    }
  });
});
