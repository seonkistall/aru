import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as syncPost } from "@/app/api/sync/route";
import {
  buildFunnelFlushBody,
  flushFunnelEvents,
  FUNNEL_DEVICE_ONLY_KEYS,
  FUNNEL_FLUSH_FLAG,
  FUNNEL_PROP_KEYS,
  redactFunnelEvent,
  setUsageSending,
  usageSendingOff,
} from "@/lib/funnel-flush";
import { clearAllDeviceData, DEVICE_DATA_KEYS, remainingDeviceDataKeys, USAGE_SENDING_KEY } from "@/lib/device-data";
import { USAGE_RETENTION_DAYS } from "@/lib/funnel-contract";
import { FUNNEL_ORDER, getFunnelEvents, recordFunnelEvent, type FunnelEvent } from "@/lib/funnel";
import { MEASUREMENT_FACTS } from "@/lib/measurement-facts";

// Every "it sends" test below runs as if the owner had filled the notice in. That the file
// ships blank, and that blank means nothing is sent, is in tests/measurement.test.ts.
vi.mock("@/lib/measurement-facts", () => import("./helpers/sample-measurement-facts"));

const root = resolve(import.meta.dirname, "..");
// Before the copy below: once process.env is a plain object, setting TZ on it does nothing.
process.env.TZ = "Asia/Seoul";
const originalEnv = { ...process.env };
/** Midnight in Korea on the sample effective date. */
const STARTS_AT = Date.parse(`${MEASUREMENT_FACTS.effectiveDate}T00:00:00+09:00`);

beforeEach(() => {
  process.env[FUNNEL_FLUSH_FLAG] = "on";
});

afterEach(() => {
  process.env = { ...originalEnv };
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

function event(overrides: Partial<FunnelEvent> = {}): FunnelEvent {
  return {
    id: "evt-1",
    kind: "scan_completed",
    visitorId: "visitor-1",
    sessionId: "session-1",
    props: { retake: false, source: "roi-calibrated" },
    ts: Date.now() - 60_000,
    ...overrides,
  };
}

/** Minimal localStorage so the cursor can be exercised in the node environment. */
function installStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  (globalThis as { window?: unknown }).window = { localStorage: storage };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  return data;
}

describe("funnel flush gate", () => {
  const attempt = async (events: FunnelEvent[], now?: number) => {
    const bodies: string[] = [];
    const result = await flushFunnelEvents({
      events,
      now,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body));
        return new Response("{}", { status: 202 });
      }) as unknown as typeof fetch,
    });
    return { result, bodies };
  };

  // An exact "on" is what keeps a stray "true" or "1" from opening an egress path.
  it("makes no request at all unless the deploy turns it on", async () => {
    installStorage();
    for (const value of [undefined, "off", "true", "1", "ON"]) {
      if (value === undefined) delete process.env[FUNNEL_FLUSH_FLAG];
      else process.env[FUNNEL_FLUSH_FLAG] = value;
      const { result, bodies } = await attempt([event()]);
      expect(result.outcome, String(value)).toBe("disabled");
      expect(bodies, String(value)).toEqual([]);
    }
    process.env[FUNNEL_FLUSH_FLAG] = "on";
    expect((await attempt([event()])).result.outcome).toBe("sent");
  });

  // A green flag test proves nothing about the browser if the read is never inlined.
  // Next replaces public env through webpack's DefinePlugin, keyed on the literal
  // expression `process.env.NEXT_PUBLIC_*` (next/dist/lib/static-env.js builds the key
  // as `process.env.${key}`), so `process.env[FUNNEL_FLUSH_FLAG]` — which reads
  // correctly here, in node — would be undefined in every browser and the flag could
  // never be turned on. The test above cannot see that; this one can.
  it("reads the flag through a literal Next can inline", () => {
    const source = readFileSync(resolve(root, "lib/measurement.ts"), "utf8");
    const body = source.slice(source.indexOf("export function measurementSwitchedOn"));
    expect(body).toContain('process.env.NEXT_PUBLIC_FUNNEL_FLUSH === "on"');
    expect(body).not.toContain("process.env[");
    for (const file of ["lib/funnel-flush.ts", "app/api/funnel/route.ts", "app/components/funnel-flush.tsx"]) {
      expect(readFileSync(resolve(root, file), "utf8"), file).not.toContain("process.env.NEXT_PUBLIC_FUNNEL_FLUSH");
    }
  });

  it("sends nothing before the effective date, whatever the notice day", async () => {
    installStorage();
    const early = event({ ts: STARTS_AT - 1000 });
    expect((await attempt([early], STARTS_AT - 1)).result.outcome).toBe("disabled");
    expect((await attempt([event({ ts: STARTS_AT })], STARTS_AT)).result.outcome).toBe("sent");
  });

  // 150 is more than one body holds: were the old ones sliced in first and dropped later, the
  // record behind them would wait for the second send.
  it("sends only records made on or after the effective date, and is not held up by older ones", async () => {
    installStorage();
    const old = Array.from({ length: 150 }, (_, i) => event({ id: `old-${i}`, ts: STARTS_AT - 1 - i }));
    const { result, bodies } = await attempt([...old, event({ id: "first-day", ts: STARTS_AT })], STARTS_AT + 1000);
    expect(result).toMatchObject({ outcome: "sent", attempted: 1 });
    expect((JSON.parse(bodies[0]) as { events: { id: string }[] }).events.map((sent) => sent.id)).toEqual(["first-day"]);
  });

  // Closing the tab can lose the answer to the last send, so the same record is offered again
  // next time. By then the daily job may have deleted it, and storing it again would keep it
  // past the 60 days /privacy promises.
  it("does not offer a record again once the server may have deleted it", async () => {
    installStorage();
    const now = STARTS_AT + 300 * 86_400_000;
    const kept = event({ id: "kept", ts: now - USAGE_RETENTION_DAYS * 86_400_000 });
    const { bodies } = await attempt([event({ id: "deleted", ts: kept.ts - 1 }), kept], now);
    expect((JSON.parse(bodies[0]) as { events: { id: string }[] }).events.map((sent) => sent.id)).toEqual(["kept"]);
  });
});

describe("the off switch on /privacy", () => {
  const send = async () => {
    const ids: string[] = [];
    const result = await flushFunnelEvents({
      fetchImpl: (async (_url: string, init: RequestInit) => {
        ids.push(...(JSON.parse(String(init.body)) as { events: { id: string }[] }).events.map((sent) => sent.id));
        return new Response("{}", { status: 202 });
      }) as unknown as typeof fetch,
    });
    return { outcome: result.outcome, ids };
  };
  const latest = () => getFunnelEvents().at(-1)!.id;

  it("is on until somebody switches it off, and then nothing is sent", async () => {
    installStorage();
    expect(usageSendingOff()).toBe(false);
    recordFunnelEvent("home_viewed");
    expect(setUsageSending(false)).toBe(true);
    expect(usageSendingOff()).toBe(true);
    expect(await send()).toEqual({ outcome: "disabled", ids: [] });
  });

  it("never sends what was recorded while it was off, even after it is switched back on", async () => {
    installStorage();
    recordFunnelEvent("home_viewed");
    setUsageSending(false);
    recordFunnelEvent("survey_viewed");
    expect(setUsageSending(true)).toBe(true);
    expect(await send()).toEqual({ outcome: "empty", ids: [] });
    recordFunnelEvent("reco_viewed");
    expect(await send()).toEqual({ outcome: "sent", ids: [latest()] });
  });

  it("covers a full log, so that none of it slips out later", async () => {
    installStorage();
    setUsageSending(false);
    for (let i = 0; i < 1005; i++) recordFunnelEvent("home_viewed");
    expect(getFunnelEvents()).toHaveLength(1000);
    setUsageSending(true);
    expect((await send()).outcome).toBe("empty");
  });

  // "모두 지우기" would otherwise switch sending back on without a word.
  it("outlives deleting everything ARU stored, and is not counted as left behind", () => {
    const data = installStorage();
    recordFunnelEvent("home_viewed");
    setUsageSending(false);
    const storage = (globalThis as unknown as { localStorage: Storage }).localStorage;
    expect(clearAllDeviceData({ local: storage, session: storage })).toEqual([]);
    expect(remainingDeviceDataKeys({ local: storage, session: storage })).toEqual([]);
    expect(getFunnelEvents()).toEqual([]);
    expect(usageSendingOff()).toBe(true);
    expect([...data.keys()]).toEqual([USAGE_SENDING_KEY]);
    expect(DEVICE_DATA_KEYS.map((entry) => entry.key as string)).not.toContain(USAGE_SENDING_KEY);
  });

  it("says so when the browser did not keep the choice", () => {
    installStorage();
    const storage = (globalThis as unknown as { localStorage: Storage }).localStorage;
    const { setItem } = storage;
    const full = () => {
      throw new Error("quota");
    };
    storage.setItem = full;
    expect(setUsageSending(false)).toBe(false);
    expect(usageSendingOff()).toBe(false);

    storage.setItem = setItem;
    expect(setUsageSending(false)).toBe(true);
    recordFunnelEvent("home_viewed");
    // The records made while off could not be retired, so it must not switch on.
    storage.setItem = full;
    expect(setUsageSending(true)).toBe(false);
    expect(usageSendingOff()).toBe(true);
  });

  it("counts a browser that refuses storage as off", async () => {
    installStorage();
    const storage = (globalThis as unknown as { localStorage: Storage }).localStorage;
    storage.getItem = () => {
      throw new Error("blocked");
    };
    expect(usageSendingOff()).toBe(true);
    const result = await flushFunnelEvents({ events: [event()], fetchImpl: (() => { throw new Error("must not be called"); }) as unknown as typeof fetch });
    expect(result.outcome).toBe("disabled");
  });
});

describe("what the flush is allowed to carry", () => {
  // The load-bearing assertion of this file. buildLocalSyncPayload() — what /ops
  // posts — reads getCropSamples(), i.e. consented face images as data URLs, plus
  // labels, pilot notes and the consent audit log. Those travel on an operator's
  // deliberate action behind a typed token. If this builder is ever replaced by that
  // one, an automatic consumer-browser path starts shipping face crops.
  it("carries funnel events and nothing else", () => {
    // Seeded, and that is the point of the test rather than decoration: every
    // device-data getter returns [] when `window` is undefined, so an assertion
    // written against a bare node environment would stay green even if this builder
    // were replaced by buildLocalSyncPayload().
    installStorage({
      gyeol_crop_samples_v1: JSON.stringify([{ id: "crop-1", image: "data:image/png;base64,AAAA", ts: 1 }]),
      gyeol_labels_v1: JSON.stringify([{ id: "label-1", ts: 1 }]),
      gyeol_consent_events_v1: JSON.stringify([{ id: "consent-1", kind: "learning_crop", granted: true, ts: 1 }]),
      gyeol_pilot_notes_v1: JSON.stringify([{ id: "note-1", participant: "P1", ts: 1 }]),
    });
    const body = buildFunnelFlushBody([event()]);
    // Cycle 6 kept the GyeolSyncPayload shape here with the four arrays pinned empty.
    // The body has no field for them at all now, so a swap to buildLocalSyncPayload()
    // is a type error rather than a silently larger payload.
    // Nor for the time of sending, which the list on /privacy does not name.
    expect(Object.keys(body).sort()).toEqual(["events", "schemaVersion"]);
    expect(body.events).toHaveLength(1);
    // Here and not only in redactFunnelEvent: this is what is posted.
    expect(body.events[0]).toEqual({ id: "evt-1", kind: "scan_completed", sessionId: "session-1", props: undefined, ts: expect.any(Number) });
    // No field anywhere in the body may carry an image, whatever route it took in.
    expect(JSON.stringify(body)).not.toContain("data:image");
  });

  // A stored event is JSON that sat in a browser ARU does not control. Spreading it
  // would forward whatever a future version, a bug or a hand edit put on it.
  it("rebuilds each event from an allowlist instead of spreading it", () => {
    const dirty = {
      ...event(),
      email: "someone@example.com",
      note: "내 피부가 너무 건조해요",
      crop: "data:image/png;base64,AAAA",
    } as unknown as FunnelEvent;
    const clean = redactFunnelEvent(dirty);
    expect(Object.keys(clean ?? {}).sort()).toEqual(["id", "kind", "props", "sessionId", "ts"]);
    expect(JSON.stringify(clean)).not.toContain("visitor-1");
    expect(JSON.stringify(clean)).not.toContain("example.com");
    expect(JSON.stringify(clean)).not.toContain("data:image");
  });

  // sanitizeProps bounds value TYPES; it cannot bound keys. On-device an accidental
  // free-text prop was a contained mistake. On a flush it is an egress of free text.
  it("drops prop keys the kind does not declare, and non-primitive values", () => {
    const clean = redactFunnelEvent(event({
      kind: "camera_blocked",
      props: { reason: "permission", freeText: "사용자가 입력한 문장", nested: { a: 1 } } as never,
    }));
    expect(clean?.props).toEqual({ reason: "permission" });
  });

  // "사진에서 읽은 내용, 테스트의 답, 추천 제품은 넣지 않아요" on /privacy is this list.
  it("keeps on the device how a photo was read, the concern count and the pick count", () => {
    for (const [kind, keys] of Object.entries(FUNNEL_DEVICE_ONLY_KEYS)) {
      const sent = redactFunnelEvent(event({ kind: kind as FunnelEvent["kind"], props: Object.fromEntries(keys.map((key) => [key, 1])) }));
      expect(sent, kind).not.toBeNull();
      expect(sent?.props, kind).toBeUndefined();
      for (const key of keys) expect(FUNNEL_PROP_KEYS[kind as FunnelEvent["kind"]], kind).not.toContain(key);
    }
    expect(FUNNEL_DEVICE_ONLY_KEYS).toEqual({
      scan_started: ["mode"],
      scan_completed: ["retake", "source"],
      survey_completed: ["concerns", "hasScan"],
      reco_viewed: ["scanApplied", "picks"],
    });
  });

  it("drops an event whose kind is not a funnel kind", () => {
    expect(redactFunnelEvent(event({ kind: "email_entered" as never }))).toBeNull();
  });

  // Mechanical, so a new call site cannot quietly widen what leaves the device.
  it("declares a prop key allowlist covering every recordFunnelEvent call site", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
        if (entry.name === "node_modules") continue;
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (rel.endsWith(".ts") || rel.endsWith(".tsx")) files.push(rel);
      }
    };
    walk("app");
    walk("lib");

    const found: { file: string; kind: string; key: string }[] = [];
    for (const file of files) {
      const source = readFileSync(resolve(root, file), "utf8");
      for (const match of source.matchAll(/recordFunnelEvent\(\s*"([a-z_]+)"\s*,\s*\{([^}]*)\}/g)) {
        const [, kind, body] = match;
        for (const part of body.split(",")) {
          const key = part.trim().split(":")[0].trim();
          if (key) found.push({ file, kind, key });
        }
      }
    }
    // The anchor: if the regex stops matching because the call shape moved, this
    // test must fail loudly rather than pass on an empty scan.
    expect(found.length).toBeGreaterThanOrEqual(12);

    const declared = (kind: string) => [
      ...(FUNNEL_PROP_KEYS[kind as keyof typeof FUNNEL_PROP_KEYS] ?? []),
      ...(FUNNEL_DEVICE_ONLY_KEYS[kind as keyof typeof FUNNEL_DEVICE_ONLY_KEYS] ?? []),
    ];
    const undeclared = found.filter(({ kind, key }) => !declared(kind).includes(key));
    expect(undeclared, `undeclared funnel props: ${JSON.stringify(undeclared)}`).toEqual([]);
    // useFunnelPageView is the other way in, and it takes no props.
    const pageViews = files.filter((file) => /useFunnelPageView\([^)]*,/.test(readFileSync(resolve(root, file), "utf8")));
    expect(pageViews, "a page view that carries props needs scanning here").toEqual([]);
    expect(Object.keys(FUNNEL_PROP_KEYS).sort()).toEqual([...FUNNEL_ORDER].sort());
  });
});

describe("the flush cannot authenticate against /api/sync", () => {
  // Cycle 6's finding, still true and still pinned — it is the whole reason
  // /api/funnel exists. POST /api/sync requires SUPABASE_SYNC_TOKEN, and a browser
  // cannot hold that secret: putting it in client JS publishes it to every visitor.
  // The flush now posts to /api/funnel instead; tests/funnel-ingest.test.ts runs the
  // same flush against that handler and gets a 202.
  it("is refused 401 when posted without the sync token", async () => {
    // >= 32 chars, or getSyncToken() rejects it and the 401 would be "no token is
    // configured" rather than "this request did not present the token".
    process.env.SUPABASE_SYNC_TOKEN = "test-sync-token-that-no-browser-can-ever-hold";
    const response = await syncPost(new Request("http://localhost/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildFunnelFlushBody([event()])),
    }));
    expect(response.status).toBe(401);
  });
});

describe("the flush cursor", () => {
  it("does not re-send events a server already acknowledged", async () => {
    installStorage({ aru_funnel_flushed_v1: JSON.stringify(["evt-1"]) });
    const bodies: string[] = [];
    const result = await flushFunnelEvents({
      events: [event({ id: "evt-1" }), event({ id: "evt-2" })],
      fetchImpl: (async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body));
        return new Response("{}", { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(result.outcome).toBe("sent");
    expect(result.attempted).toBe(1);
    expect(bodies[0]).toContain("evt-2");
    expect(bodies[0]).not.toContain("evt-1");
  });

  // Defect found hunting this path for what the ingest endpoint would inherit. The
  // cursor was written from the REDACTED ids, and redactFunnelEvent truncates an id to
  // FUNNEL_ID_MAX. An id longer than that was acknowledged under its prefix, which
  // pendingFunnelEvents never matches, so the device re-POSTed the same event on every
  // page-hide for the life of the browser profile — and now against a public endpoint
  // with a rate limit, so the device eventually spends its whole budget on one event.
  it("records the id as this device stores it, not as the wire truncates it", async () => {
    const data = installStorage();
    process.env[FUNNEL_FLUSH_FLAG] = "on";
    const longId = `evt-${"x".repeat(120)}`;
    const send = (async () => new Response("{}", { status: 202 })) as unknown as typeof fetch;

    const first = await flushFunnelEvents({ events: [event({ id: longId })], fetchImpl: send });
    expect(first.outcome).toBe("sent");
    const [recorded] = JSON.parse(data.get("aru_funnel_flushed_v1") ?? "[]") as string[];
    expect(recorded).toHaveLength(longId.length);
    expect(recorded).toBe(longId);

    let calls = 0;
    const second = await flushFunnelEvents({
      events: [event({ id: longId })],
      fetchImpl: (async () => {
        calls++;
        return new Response("{}", { status: 202 });
      }) as unknown as typeof fetch,
    });
    expect(second.outcome).toBe("empty");
    expect(calls).toBe(0);
  });

  // The same defect's other half. An event the redactor drops outright never reached
  // the cursor, so it was offered, dropped, and offered again on the next flush
  // forever — and while it was the only thing pending, the flush returned "empty" and
  // the device's real events behind it never moved either.
  it("retires an event no server could ever accept", async () => {
    const data = installStorage();
    process.env[FUNNEL_FLUSH_FLAG] = "on";
    let calls = 0;
    const result = await flushFunnelEvents({
      events: [event({ id: "retired-kind", kind: "email_entered" as never })],
      fetchImpl: (async () => {
        calls++;
        return new Response("{}", { status: 202 });
      }) as unknown as typeof fetch,
    });
    expect(result.outcome).toBe("empty");
    expect(calls).toBe(0);
    expect(JSON.parse(data.get("aru_funnel_flushed_v1") ?? "[]")).toEqual(["retired-kind"]);
  });

  // The reason the transport is fetch and not navigator.sendBeacon: a beacon reports
  // only that the request was queued, so a beacon flush would advance the cursor over
  // the 401 above and delete exactly the events it was meant to deliver.
  it("does not advance over a refusal", async () => {
    const data = installStorage();
    process.env[FUNNEL_FLUSH_FLAG] = "on";
    const result = await flushFunnelEvents({
      events: [event({ id: "evt-9" })],
      fetchImpl: (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch,
    });
    expect(result.outcome).toBe("rejected");
    expect(result.status).toBe(401);
    expect(data.get("aru_funnel_flushed_v1")).toBeUndefined();
  });

  // A device whose clock runs days fast believes measurement has begun. Its records are from
  // before the date, whatever they say, and offering them again after it would store them.
  it("retires what the server says came while measurement was off, and keeps what it could not store", async () => {
    const data = installStorage();
    const answer = async (status: number, id: string) =>
      (await flushFunnelEvents({ events: [event({ id })], fetchImpl: (async () => new Response("{}", { status })) as unknown as typeof fetch })).outcome;
    expect(await answer(503, "later")).toBe("rejected");
    expect(await answer(409, "early")).toBe("rejected");
    expect(JSON.parse(data.get("aru_funnel_flushed_v1") ?? "[]")).toEqual(["early"]);
  });
});
