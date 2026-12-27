import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdvanceNotice } from "@/app/components/advance-notice";
import Home from "@/app/page";
import Log from "@/app/log/page";
import Privacy from "@/app/privacy/page";
import LanguageEntryPage from "@/app/t/[lang]/page";
import { FUNNEL_ORDER } from "@/lib/funnel";
import { FUNNEL_PROP_KEYS, USAGE_RETENTION_DAYS } from "@/lib/funnel-contract";
import { LANGS, setCurrentLang, t, type Lang } from "@/lib/i18n/core";
import type { MeasurementPhase } from "@/lib/measurement";
import "@/lib/i18n/all";

/**
 * /privacy says what is true on the day it is read, in five languages: before measurement,
 * while it is announced, while it runs, and for a browser that switched it off.
 */
const now = vi.hoisted(() => ({ phase: "off" as string, off: false, held: false, read: () => {} }));
vi.mock("@/app/use-measurement", () => ({ useMeasurement: () => now }));
/** States a page only reaches in a browser: /privacy asking before it deletes, /log once it has read the device. */
const shown = vi.hoisted(() => ({ confirm: false, ready: false }));
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  const useState = (initial: unknown) => {
    if (initial === "idle" && shown.confirm) return real.useState<unknown>("confirm");
    // The first flag /log keeps.
    if (initial === false && shown.ready) return (shown.ready = false), real.useState<unknown>(true);
    return real.useState(initial);
  };
  return { ...real, useState };
});
/** What /privacy hands the switch. */
const given = vi.hoisted(() => ({ onSwitch: undefined as undefined | (() => void) }));
vi.mock("@/app/privacy/usage-section", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/app/privacy/usage-section")>();
  return { ...real, UsageSection: (props: Parameters<typeof real.UsageSection>[0]) => ((given.onSwitch = props.onSwitch), real.UsageSection(props)) };
});
vi.mock("@/lib/measurement-facts", () => import("./helpers/sample-measurement-facts"));
vi.mock("@/lib/i18n", async () => {
  const core = await import("@/lib/i18n/core");
  return { t: core.t, useLanguage: () => ({}) };
});

const flag = process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
beforeEach(() => {
  process.env.NEXT_PUBLIC_FUNNEL_FLUSH = "on";
});
afterEach(() => {
  setCurrentLang("ko");
  Object.assign(shown, { confirm: false, ready: false });
  if (flag === undefined) delete process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
  else process.env.NEXT_PUBLIC_FUNNEL_FLUSH = flag;
});

const decode = (html: string) => html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
function page(lang: Lang, phase: MeasurementPhase, off = false, held = phase === "on") {
  setCurrentLang(lang);
  Object.assign(now, { phase, off, held });
  if (phase === "off") delete process.env.NEXT_PUBLIC_FUNNEL_FLUSH;
  else process.env.NEXT_PUBLIC_FUNNEL_FLUSH = "on";
  const html = decode(renderToStaticMarkup(createElement(Privacy)));
  const has = (source: string) => html.includes(t(source));
  return { html, has };
}

const TRUE_WHILE_NOTHING_IS_SENT = [
  "지금은 이 기록을 외부로 보내지 않아요.",
  "기본 촬영은 기기에서 처리하고, 필요한 기능만 직접 선택할 수 있어요.",
  "선택한 기능만 사용해요",
];
const TRUE_ONCE_IT_IS = [
  "이용 기록 보내기가 켜져 있으면 그중 일부를 서버로 보내요.",
  "기본 촬영은 기기에서 처리해요. 서버로 보내는 것과 끄는 방법도 아래에 적었어요.",
  "이 세 가지는 선택할 때만 써요",
  "이미 보낸 이용 기록은 60일 안에 자동으로 지워져요.",
];
const TRUE_WHILE_THIS_BROWSER_SENDS = [
  "이용 기록은 서버로 보내요",
  "친구 링크로 들어왔다는 사실은 이용 기록에 들어가요.",
  "판매처 링크라면 판매처와 누른 화면은 이용 기록으로도 보내고, 제품 화면에서는 언어도 함께 보내요.",
];

describe.each(LANGS.map(({ code }) => code))("/privacy in %s", (lang) => {
  it("says nothing is sent while measurement is off, and offers no switch for it", () => {
    const { html, has } = page(lang, "off");
    for (const source of TRUE_WHILE_NOTHING_IS_SENT) expect(has(source), source).toBe(true);
    for (const source of [...TRUE_ONCE_IT_IS, ...TRUE_WHILE_THIS_BROWSER_SENDS]) expect(has(source), source).toBe(false);
    expect(html).not.toContain('id="usage"');
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain('data-testid="advance-notice"');
  });

  it("announces it with the switch already there, while still saying nothing is sent", () => {
    const { html, has } = page(lang, "announced");
    expect(html).toContain('data-testid="advance-notice"');
    expect(html).toMatch(/<input[^>]*role="switch"[^>]*checked/);
    for (const source of TRUE_WHILE_NOTHING_IS_SENT) expect(has(source), source).toBe(true);
    for (const source of [...TRUE_ONCE_IT_IS, ...TRUE_WHILE_THIS_BROWSER_SENDS]) expect(has(source), source).toBe(false);
    expect(page(lang, "announced", true).has("이 브라우저에서는 꺼 두었어요.")).toBe(true);
  });

  it("promises the same number of days in every language", () => {
    const sources = ["page.tsx", "usage-section.tsx"].flatMap((file) =>
      [...readFileSync(resolve(import.meta.dirname, "../app/privacy", file), "utf8").matchAll(/t\("([^"]*60일[^"]*)"/g)].map((match) => match[1]));
    expect(sources.length).toBeGreaterThanOrEqual(4);
    setCurrentLang(lang);
    for (const source of sources) expect(t(source).match(/\d+/g), source).toContain("60");
  });

  it("says what is sent once it is on", () => {
    const { html, has } = page(lang, "on");
    for (const source of TRUE_WHILE_NOTHING_IS_SENT) expect(has(source), source).toBe(false);
    for (const source of [...TRUE_ONCE_IT_IS, ...TRUE_WHILE_THIS_BROWSER_SENDS]) expect(has(source), source).toBe(true);
    expect(html).not.toContain('data-testid="advance-notice"');
    // The owner's facts, each where a reader looks for it.
    for (const fact of ["Sample Operator", "Sample Officer", "mailto:sample@example.com", "https://example.com/hosting", "https://example.com/database"]) {
      expect(html).toContain(fact);
    }
  });

  it("does not tell a browser that switched it off that its records are sent", () => {
    const { html, has } = page(lang, "on", true);
    expect(html).toMatch(/<input[^>]*role="switch"/);
    expect(html).not.toMatch(/<input[^>]*role="switch"[^>]*checked/);
    expect(has("이 브라우저에서는 꺼 두었어요.")).toBe(true);
    for (const source of TRUE_WHILE_THIS_BROWSER_SENDS) expect(has(source), source).toBe(false);
  });

  // The owner took the switch away again. Rows sent before that stay for up to 50 days more.
  it("still says what happens to records already sent, and whom to ask, once measurement is stopped", () => {
    const { html, has } = page(lang, "off", false, true);
    for (const source of TRUE_WHILE_NOTHING_IS_SENT) expect(has(source), source).toBe(true);
    expect(has("이미 보낸 이용 기록은 60일 안에 자동으로 지워져요.")).toBe(true);
    expect(has("이용 기록의 열람, 정정, 삭제, 처리 정지는 본인이나 법정대리인이 위 이메일로 요청할 수 있어요. 기록을 골라낼 수 없으면 그 이유를 알려 드려요.")).toBe(true);
    for (const fact of ["Sample Operator", "Sample Officer", "mailto:sample@example.com"]) expect(html).toContain(fact);
    expect(html).not.toContain('role="switch"');
  });

  it("says before deleting what the deletion does not reach", () => {
    shown.confirm = true;
    const SENT = "촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림, 연구 서버 데이터, 이미 보낸 이용 기록은 포함되지 않아요.";
    const NOTHING_SENT = "촬영 결과, 질문 답변, 체크인과 설정이 삭제돼요. 이메일 알림과 연구 서버 데이터는 포함되지 않아요.";
    const STAYS_OFF = "이용 기록 보내기는 꺼진 상태로 남아요.";
    for (const [phase, off, held, sent, staysOff] of [
      ["off", false, false, false, false],
      ["announced", true, false, false, true],
      ["on", false, true, true, false],
      ["on", true, true, true, true],
      ["off", true, true, true, true],
    ] as const) {
      const { has } = page(lang, phase, off, held);
      expect([has(SENT), has(NOTHING_SENT), has(STAYS_OFF)], `${phase} ${off} ${held}`).toEqual([sent, !sent, staysOff]);
    }
  });

  it("leaves no blank, no placeholder and no Korean in another language", () => {
    for (const [phase, off] of [["announced", false], ["on", false], ["on", true]] as const) {
      const { html } = page(lang, phase, off);
      expect(html).not.toMatch(/\{\w+\}|undefined|Invalid Date|NaN/);
      if (lang !== "ko") expect(html.match(/[가-힣]+/g) ?? []).toEqual([]);
    }
  });
});

describe("the advance notice on the home and landing pages", () => {
  const render = (phase: MeasurementPhase, off = false) => {
    Object.assign(now, { phase, off });
    return decode(renderToStaticMarkup(createElement(AdvanceNotice)));
  };

  it("is there only between the notice day and the effective date", () => {
    expect(render("off")).toBe("");
    expect(render("on")).toBe("");
    const html = render("announced");
    expect(html).toContain("1월 8일부터");
    expect(html).toContain('href="/privacy#usage-switch"');
  });

  it("is on both pages people arrive at", async () => {
    setCurrentLang("ko");
    Object.assign(now, { phase: "announced", off: false });
    for (const element of [createElement(Home), await LanguageEntryPage({ params: Promise.resolve({ lang: "ko" }) })]) {
      expect(renderToStaticMarkup(element)).toContain('data-testid="advance-notice"');
    }
  });

  it("says so instead of offering the switch again when it is already off", () => {
    const html = render("announced", true);
    expect(html).toContain("이 브라우저에서는 꺼 두었어요.");
    expect(html).not.toContain("href=");
  });
});

describe("what the owner filled in, and where it is printed", () => {
  it("gives the dates, companies, countries and the legal item their own places", () => {
    const { html } = page("ko", "on");
    for (const line of [
      "2025년 1월 8일부터 생긴 기록만 보내요.",
      "2025년 1월 8일부터는 일부를 서버로 보내고 60일 안에 지워요.",
      "공고일 2025년 1월 1일, 시행일 2025년 1월 8일",
      "이용 기록과 접속 정보를 대한민국 및 미국에서 처리해요.",
      "이용 기록을 대한민국에 보관하고 60일 안에 지워요. 운영 로그는 싱가포르에서, 기술 지원 중 조회는 싱가포르 및 유럽 연합에서 이루어질 수 있어요.",
      "제28조의8 제1항 제5호예요.",
    ]) expect(html).toContain(line);
    expect(html).toContain('id="usage-switch"');
  });

  it("lets the switch tell the page to look again", () => {
    page("ko", "announced");
    expect(given.onSwitch).toBe(now.read);
  });
});

describe("the last line of /log", () => {
  const ALL_STAYS = "기록은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.";
  const ANSWERS_STAY = "남긴 답과 제품 이름은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.";
  it("claims only the answers stay once usage records are sent", () => {
    for (const phase of ["off", "announced", "on"] as const) {
      Object.assign(now, { phase, off: false });
      shown.ready = true;
      const html = renderToStaticMarkup(createElement(Log));
      expect([html.includes(ALL_STAYS), html.includes(ANSWERS_STAY)], phase).toEqual([phase !== "on", phase === "on"]);
    }
  });
});

/** The notice is a list of what is sent. A key or a kind added to the wire has to be added to
 *  the notice first, in five languages, with its own advance notice. */
describe("the notice and the wire say the same thing", () => {
  it("names every kind of record and every value that is sent", () => {
    const NAMED: Record<string, { in: string; keys: string[] }> = {
      home_viewed: { in: "첫 화면", keys: [] },
      scan_opened: { in: "촬영, 테스트", keys: [] },
      survey_viewed: { in: "테스트, 결과", keys: [] },
      reco_viewed: { in: "결과, 제품", keys: [] },
      care_viewed: { in: "제품, 기록", keys: [] },
      log_viewed: { in: "기록, 체크인", keys: [] },
      checkin_opened: { in: "체크인 중", keys: [] },
      share_landed: { in: "친구 링크로 들어왔는지", keys: [] },
      scan_started: { in: "촬영을 시작하고", keys: [] },
      scan_completed: { in: "마쳤는지, 테스트를", keys: [] },
      survey_completed: { in: "테스트를 마쳤는지", keys: [] },
      log_saved: { in: "첫 기록부터 몇 주째인지", keys: ["week"] },
      share_clicked: { in: "어느 화면에서 어떤 방법으로 공유했는지", keys: ["surface", "mode"] },
      commerce_clicked: { in: "어느 화면에서 어떤 판매처를 눌렀는지", keys: ["placement", "merchant"] },
      camera_blocked: { in: "카메라가 열리지 않거나", keys: ["reason"] },
      camera_interrupted: { in: "멈췄다면 그 이유", keys: ["reason"] },
    };
    const { html } = page("ko", "on");
    expect(Object.keys(NAMED).sort()).toEqual([...FUNNEL_ORDER].sort());
    for (const kind of FUNNEL_ORDER) {
      expect(html, kind).toContain(NAMED[kind].in);
      expect([...FUNNEL_PROP_KEYS[kind]], kind).toEqual(NAMED[kind].keys);
    }
  });

  it("deletes well inside the 60 days it promises", () => {
    // A daily job, plus seven days a database backup may keep a deleted row.
    expect(USAGE_RETENTION_DAYS + 7 + 1).toBeLessThan(60);
  });
});
