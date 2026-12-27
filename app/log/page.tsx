"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "@/app/components/brand";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { WeekChart, type StartMark } from "@/app/components/week-chart";
import { useFunnelPageView } from "@/app/use-funnel-page-view";
import { useMeasurement } from "@/app/use-measurement";
import { useOnReturn } from "@/app/use-on-return";
import { recordFunnelEvent } from "@/lib/funnel";
import { checkinAnswered, checkinRound } from "@/lib/checkin-round";
import { currentType } from "@/lib/current-type";
import { halfLog, keepHalfLog, type HalfAnswers } from "@/lib/half-log";
import { getLang, t } from "@/lib/i18n/core";
import { inAppBrowser } from "@/lib/in-app";
import {
  addShelfItem,
  aroundStart,
  chartWeeks,
  getShelf,
  getSkinLog,
  loggedThisWeek,
  logWeekNumber,
  removeShelfItem,
  saveSkinLog,
  SHELF_NAME_MAX,
  weeklyReminderIcs,
  weekStart,
  weekTexture,
  withCurrentType,
  type LogLevel,
  type SkinLogEntry,
} from "@/lib/skin-log";
import { getCheckins, getProductUses, removeProductUse } from "@/lib/store";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import type { Axis, TextureKey } from "@/lib/texture-type";

const QUESTIONS: Record<Axis, { ask: string; options: [string, string, string] }> = {
  shine: { ask: "이번 주 번들거림은?", options: ["평소보다 덜", "평소만큼", "평소보다 더"] },
  thirst: { ask: "당기는 느낌은?", options: ["평소보다 덜", "평소만큼", "평소보다 더"] },
  quick: { ask: "따갑거나 붉어진 날은?", options: ["평소보다 덜", "평소만큼", "평소보다 더"] },
};

const clock = () => Date.now();

type Shelf = { id: string; name: string; ts: number; own: boolean; checkinDue: boolean };

/** yyyy-mm-dd in local time, the value an <input type="date"> takes. */
function dateValue(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function SkinLog() {
  useFunnelPageView("log_viewed");
  const { phase } = useMeasurement();
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(0);
  const [base, setBase] = useState<TextureKey | null>(null);
  const [log, setLog] = useState<SkinLogEntry[]>([]);
  const [shelf, setShelf] = useState<Shelf[]>([]);
  const [answers, setAnswers] = useState<HalfAnswers>({});
  const [editing, setEditing] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [name, setName] = useState("");
  const [started, setStarted] = useState("");
  const [shelfState, setShelfState] = useState<"idle" | "added" | "failed">("idle");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shelfRef = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const today = useRef("");

  async function readShelf() {
    const [uses, checkins] = await Promise.all([getProductUses().catch(() => []), getCheckins().catch(() => [])]);
    const at = clock();
    const seen = new Set<string>();
    const picked = uses.filter((use) => (seen.has(use.sku_id) ? false : seen.add(use.sku_id)));
    setShelf(
      [
        ...picked.map((use) => ({ id: use.sku_id, name: t(use.name), ts: use.ts, own: false, checkinDue: checkinRound(use.ts, at) > 0 && !checkinAnswered(checkins, use, at) })),
        ...getShelf().map((item) => ({ ...item, own: true, checkinDue: false })),
      ].sort((a, b) => b.ts - a.ts)
    );
  }

  /** Which week and day it is now. A date the visitor picked stays; one that was only
   *  today's moves on with the day. In a new week nothing is being edited, and answers left
   *  half given in the old one are not this week's. */
  function readClock() {
    const at = clock();
    const before = today.current;
    today.current = dateValue(at);
    if (weekStart(now) !== weekStart(at)) {
      setEditing(false);
      setAnswers(halfLog(weekStart(at)));
    }
    setNow(at);
    setStarted((value) => (value === before ? today.current : value));
  }

  /** What is on the device, which another tab may have added to since. */
  function readDevice() {
    const type = currentType();
    setBase(type);
    setLog(withCurrentType(getSkinLog(), clock(), type));
    void readShelf();
  }

  useEffect(() => {
    // Device storage is client-only, so it is read after mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    readClock();
    readDevice();
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at mount
  }, []);

  // Coming back to a tab or an installed app a week later is how this page is meant to be used.
  useOnReturn(() => {
    readClock();
    readDevice();
  });

  useEffect(() => {
    // Saving, editing and leaving the edit each replace the half of the screen the pressed
    // button was in. Without this, focus falls to the page and nothing is announced.
    if (!moveFocus.current) return;
    moveFocus.current = false;
    headingRef.current?.focus({ preventScroll: true });
  }, [log, editing]);

  if (!ready) return <main style={{ minHeight: "100svh" }} />;

  const thisWeek = loggedThisWeek(log, now);
  const asking = !thisWeek || editing;

  function answer(axis: Axis, level: LogLevel) {
    if (!base) return;
    // From the answers of this week, not the ones on screen: a page left open over Sunday
    // midnight still shows last week's, and nothing has told it that a new week began.
    const week = weekStart(clock());
    const next = { ...halfLog(week), [axis]: level };
    keepHalfLog(week, next);
    if (week !== weekStart(now)) readClock();
    setAnswers(next);
    if (next.shine === undefined || next.thirst === undefined || next.quick === undefined) return;
    const before = getSkinLog();
    const at = clock();
    const saved = saveSkinLog({ shine: next.shine, thirst: next.thirst, quick: next.quick, base, ts: at });
    setSaveFailed(!saved);
    if (!saved) return;
    const updated = withCurrentType(getSkinLog(), clock(), base);
    keepHalfLog(0, {});
    setAnswers({});
    moveFocus.current = true;
    setEditing(false);
    setLog(updated);
    readClock();
    // Once a week: correcting this week's answers is not another week logged. Counted with this
    // week's row in, which is the first one when the rest are from a clock that ran ahead.
    const nth = logWeekNumber(updated, at);
    if (!loggedThisWeek(before, at)) recordFunnelEvent("log_saved", { week: nth });
    window.scrollTo({ top: 0 });
  }

  function edit(on: boolean) {
    moveFocus.current = true;
    setEditing(on);
    if (on) return;
    // "Leave as is" drops what was tapped.
    keepHalfLog(0, {});
    setAnswers({});
  }

  function addToShelf() {
    const picked = started ? new Date(`${started}T12:00:00`).getTime() : clock();
    const startedAt = Number.isFinite(picked) ? Math.min(picked, clock()) : clock();
    if (!name.trim()) return;
    const saved = addShelfItem(name, startedAt);
    setShelfState(saved ? "added" : "failed");
    if (!saved) return;
    setName("");
    readClock();
    setStarted(today.current);
    void readShelf();
  }

  function addReminder() {
    const ics = weeklyReminderIcs({ title: t("아루: 이번 주 피부 기록하기"), url: `${window.location.origin}/log`, now: clock() });
    const link = document.createElement("a");
    const href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    link.href = href;
    link.download = "aru-weekly.ics";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 4000);
  }

  const shown = thisWeek ? weekTexture(thisWeek) : null;
  const marks: StartMark[] = shelf.map((item) => ({ name: item.name, ts: item.ts }));
  const checkinDue = shelf.some((item) => item.checkinDue);
  const chart = chartWeeks(log, now);
  // The type can stay the same in a week that was "more" of what it already is.
  const asUsual = thisWeek !== null && AXES.every((axis) => thisWeek[axis] === 1);

  return (
    <main className="with-tabbar">
      {shown && !asking ? (
        <section data-testid="week-result" className="under-header" style={{ background: texBg(shown), overflow: "hidden" }}>
          <div className="page" style={{ paddingTop: 10, paddingBottom: 18 }}>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)" }}>{t("이번 주 내 피부")}</p>
            <h1 ref={headingRef} tabIndex={-1} className="d1">{t(TEXTURE_COPY[shown].name)}</h1>
            <p style={{ margin: "8px 0 0", fontSize: 16.5, lineHeight: 1.5, color: "var(--ink)" }}>
              {asUsual
                ? t("평소 내 제형 그대로예요.")
                : t("평소에는 {name} 타입이에요.", { name: t(TEXTURE_COPY[thisWeek?.base ?? shown].name) })}
            </p>
            <TextureImage k={shown} eager style={{ width: "min(76%, 330px)", margin: "0 auto", animation: "aru-press .5s cubic-bezier(.2,.7,.2,1)" }} />
            <button type="button" className="link" onClick={() => edit(true)}>{t("이번 주 기록 고치기")}</button>
          </div>
        </section>
      ) : (
        <div className="page page-top" style={{ paddingBottom: 0 }}>
          <h1 ref={headingRef} tabIndex={-1} className="d2">{t("이번 주 피부, 어땠어요?")}</h1>
          {base ? (
            <>
              <p className="body" style={{ marginTop: 8 }}>{t("평소와 비교해서 골라 주세요. 세 번 누르면 저장돼요.")}</p>
              {AXES.map((axis) => {
                const labelId = `log-${axis}`;
                return (
                  <section key={axis} style={{ marginTop: 26 }}>
                    <h2 id={labelId} className="d3">{t(QUESTIONS[axis].ask)}</h2>
                    <div role="group" aria-labelledby={labelId} style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 12 }}>
                      {QUESTIONS[axis].options.map((option, level) => (
                        <button key={option} type="button" className="chip" style={{ minHeight: 60, paddingInline: 6 }} aria-pressed={answers[axis] === level} onClick={() => answer(axis, level as LogLevel)}>
                          {t(option)}
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
              {saveFailed && <p role="alert" style={{ margin: "14px 0 0", fontSize: 14, color: "var(--alert)" }}>{t("저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.")}</p>}
              {editing && <button type="button" className="link link-muted" style={{ marginTop: 10 }} onClick={() => edit(false)}>{t("그대로 두기")}</button>}
            </>
          ) : (
            <>
              <p className="body" style={{ marginTop: 8 }}>{t("평소 내 피부를 알아야 비교할 수 있어요. 먼저 질문 5개에 답해 주세요.")}</p>
              <Link href="/survey" className="btn btn-ink" style={{ marginTop: 20 }}>{t("내 제형 찾기")}</Link>
            </>
          )}
        </div>
      )}

      <div className="page">
        {log.length >= 2 ? (
          <section style={section}>
            <h2 className="d2">{chart.current ? t("최근 {n}주", { n: chart.weeks.length }) : t("지난 기록")}</h2>
            <WeekChart key={`${log.length} ${weekStart(now)}`} weeks={chart.weeks} marks={marks} lang={getLang()} />
          </section>
        ) : (
          thisWeek && !asking && <p className="body" style={{ marginTop: 28 }}>{t("다음 주에 한 번 더 기록하면 여기에서 변화를 볼 수 있어요.")}</p>
        )}

        {thisWeek && !asking && (
          <section style={section}>
            <h2 className="d3">{t("다음 주에 잊지 않으려면")}</h2>
            {inAppBrowser() ? (
              // Such a browser may drop the calendar file without a word, and the link inside
              // it would open in another one, where this log is not.
              <p className="body" style={{ marginTop: 6 }}>{t("지금은 앱 안에서 열린 브라우저예요. 다른 브라우저에서는 이 기록이 보이지 않으니, 다음 주에도 같은 앱에서 이 페이지를 열어 주세요.")}</p>
            ) : (
              <>
                <p className="body" style={{ marginTop: 6 }}>{t("내 캘린더에 매주 알림을 넣어 둘 수 있어요. 알림의 링크는 지금 이 브라우저에서 열어야 기록이 이어져요.")}</p>
                <button type="button" className="btn btn-line btn-sm" style={{ marginTop: 14 }} onClick={addReminder}>{t("캘린더에 추가하기")}</button>
              </>
            )}
          </section>
        )}

        <section style={section}>
          <h2 ref={shelfRef} tabIndex={-1} className="d2">{t("내 화장대")}</h2>
          <p className="body" style={{ marginTop: 8 }}>{t("쓰고 있는 제품과 시작한 날을 적어 두면, 시작 전과 후의 기록을 나란히 볼 수 있어요.")}</p>
          <ul style={{ listStyle: "none", margin: "16px 0 0", padding: 0 }}>
            {shelf.map((item) => (
              <li key={item.id} data-testid="shelf-item" style={{ padding: "14px 0", borderTop: "1px solid var(--line)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <p dir="auto" style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)" }}>{item.name}</p>
                    <p className="small">{t("{date} 시작", { date: new Date(item.ts).toLocaleDateString(getLang(), { month: "long", day: "numeric" }) })}</p>
                  </div>
                  <button
                    type="button"
                    className="link link-muted"
                    aria-label={t("{name} 지우기", { name: item.name })}
                    style={{ minWidth: "var(--tap-min)", justifyContent: "center" }}
                    onClick={() => {
                      if (item.own) removeShelfItem(item.id);
                      else removeProductUse(item.id);
                      void readShelf();
                      shelfRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    <CloseIcon size={20} />
                  </button>
                </div>
                <BeforeAfter log={log} startedAt={item.ts} />
              </li>
            ))}
          </ul>
          <form
            className="stack"
            style={{ marginTop: 16, gap: 10 }}
            onSubmit={(event) => {
              event.preventDefault();
              addToShelf();
            }}
          >
            <input className="field" type="text" maxLength={SHELF_NAME_MAX} aria-label={t("제품 이름")} placeholder={t("제품 이름")} value={name} onChange={(event) => setName(event.target.value)} />
            <label style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "center", gap: 14, fontSize: 15, color: "var(--ink-soft)" }}>
              {t("시작한 날")}
              <input className="field" type="date" max={dateValue(now)} value={started} onChange={(event) => setStarted(event.target.value)} />
            </label>
            <button type="submit" className="btn btn-quiet btn-sm" aria-disabled={!name.trim()}>{t("화장대에 추가하기")}</button>
            <p role="status" className="sr-only">{shelfState === "added" ? t("화장대에 추가했어요.") : ""}</p>
            {shelfState === "failed" && <p role="alert" style={{ margin: 0, fontSize: 14, color: "var(--alert)" }}>{t("저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.")}</p>}
          </form>
          {checkinDue && <Link href="/checkin" className="link" style={{ marginTop: 14 }}>{t("2주 쓴 제품, 어땠는지 남기기")}</Link>}
        </section>

        <p className="small" style={{ marginTop: 44, display: "flex", gap: 8 }}>
          <CheckIcon size={18} />
          {phase === "on"
            ? t("남긴 답과 제품 이름은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.")
            : t("기록은 이 브라우저에만 저장돼요. 지우고 싶으면 개인정보 화면에서 언제든 지울 수 있어요.")}
        </p>
        <Link href="/privacy" className="link link-muted">{t("개인정보와 동의")}</Link>
      </div>
    </main>
  );
}

const section: React.CSSProperties = { marginTop: 48 };

/** How often "more than usual" was marked before and after a product was started. A count
 *  of the visitor's own notes; the sentence under it says it is not proof of a cause. */
function BeforeAfter({ log, startedAt }: { log: SkinLogEntry[]; startedAt: number }) {
  const around = aroundStart(log, startedAt);
  if (!around) return null;
  return (
    <div data-testid="before-after" style={{ marginTop: 10, padding: "12px 14px", borderRadius: 10, background: "var(--surface-tint)" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14.5 }}>
        <thead>
          <tr style={{ color: "var(--text-muted)" }}>
            <th scope="col" style={{ ...cell, textAlign: "start", fontWeight: 500 }}>{t("평소보다 심했던 주")}</th>
            <th scope="col" style={{ ...cell, fontWeight: 500 }}>{t("전 {n}주", { n: around.before })}</th>
            <th scope="col" style={{ ...cell, fontWeight: 500 }}>{t("후 {n}주", { n: around.after })}</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {AXES.map((axis) => (
            <tr key={axis}>
              <th scope="row" style={{ ...cell, textAlign: "start", fontWeight: 600 }}>{t(AXIS_COPY[axis].label)}</th>
              <td style={cell}>{t("{n}번", { n: around.more[axis].before })}</td>
              <td style={cell}>{t("{n}번", { n: around.more[axis].after })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="tiny" style={{ marginTop: 6 }}>{t("내가 남긴 기록을 센 숫자예요. 제품 때문인지는 알 수 없어요.")}</p>
    </div>
  );
}

const cell: React.CSSProperties = { padding: "5px 0", textAlign: "end", color: "var(--ink)" };
