"use client";

import { useState } from "react";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import { weekSpan, weekStart, weekTexture, type SkinLogEntry } from "@/lib/skin-log";
import { t } from "@/lib/i18n/core";
import { inline } from "@/lib/recommend";
import type { Axis } from "@/lib/texture-type";
import { TextureImage, texBg } from "./texture-image";

export type StartMark = { name: string; ts: number };

/**
 * Up to twelve weeks of the log: one column per calendar week, one row per question, a dot
 * at less / usual / more. One ink throughout, because the row already says which question
 * it is. A week without a row stays an empty column instead of being joined across. The
 * column under the finger opens as text below, which is also how a keyboard reaches it.
 */
export function WeekChart({ log, marks, lang }: { log: SkinLogEntry[]; marks: StartMark[]; lang: string }) {
  const last = weekStart(log[log.length - 1].ts);
  const span = weekSpan(log);
  const weeks = Array.from({ length: span }, (_, i) => {
    const d = new Date(last);
    d.setDate(d.getDate() - (span - 1 - i) * 7);
    const start = d.getTime();
    return {
      start,
      entry: log.find((row) => weekStart(row.ts) === start) ?? null,
      started: marks.filter((mark) => weekStart(mark.ts) === start).map((mark) => mark.name),
    };
  });
  const [open, setOpen] = useState(span - 1);
  const picked = weeks[Math.min(open, span - 1)];
  const day = (ts: number) => new Date(ts).toLocaleDateString(lang, { month: "numeric", day: "numeric" });
  const words = [inline("평소보다 덜"), inline("평소만큼"), inline("평소보다 더")];
  const answer = (axis: Axis, word: string) => (lang === "en" ? `${t(AXIS_COPY[axis].label)}: ${word}` : `${t(AXIS_COPY[axis].label)} ${word}`);
  const columns = `repeat(${span}, minmax(0, 1fr))`;

  return (
    <figure data-testid="week-chart" style={{ margin: "18px 0 0" }}>
      <div style={{ position: "relative" }}>
        <div aria-hidden style={{ display: "grid", gridTemplateColumns: columns, gap: 2 }}>
          {weeks.map((week) => {
            const key = week.entry ? weekTexture(week.entry) : null;
            return (
              <div key={week.start} style={{ aspectRatio: "1 / 1", maxHeight: 64, width: "100%", overflow: "hidden", borderRadius: 4, background: key ? texBg(key) : "var(--surface-tint)" }}>
                {key && <TextureImage k={key} small style={{ height: "100%", objectFit: "cover" }} />}
              </div>
            );
          })}
        </div>
        {AXES.map((axis) => (
          <div key={axis} aria-hidden style={{ marginTop: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: "var(--ink)" }}>{t(AXIS_COPY[axis].label)}</p>
            <div style={{ position: "relative", display: "grid", gridTemplateColumns: columns, height: 48, marginTop: 4 }}>
              <span style={{ position: "absolute", insetInline: 0, top: 24, borderTop: "1px solid var(--line)" }} />
              {weeks.map((week) => (
                <span key={week.start} style={{ position: "relative" }}>
                  {week.entry && (
                    <span style={{ position: "absolute", insetInlineStart: "50%", marginInlineStart: -5, top: 19 - (week.entry[axis] - 1) * 17, width: 10, height: 10, borderRadius: 5, background: "var(--ink)" }} />
                  )}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div aria-hidden style={{ display: "grid", gridTemplateColumns: columns, marginTop: 4, minHeight: 20 }}>
          {weeks.map((week) => (
            <span key={week.start} style={{ display: "flex", justifyContent: "center" }}>
              {week.started.length > 0 && <span style={{ width: 0, height: 0, borderInline: "6px solid transparent", borderBottom: "9px solid var(--ink)" }} />}
            </span>
          ))}
        </div>
        <div role="group" aria-label={t("주 고르기")} style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: columns }}>
          {weeks.map((week, i) => (
            <button
              key={week.start}
              type="button"
              aria-pressed={i === open}
              aria-label={t("{date} 주", { date: day(week.start) })}
              onClick={() => setOpen(i)}
              onPointerEnter={(event) => event.pointerType === "mouse" && setOpen(i)}
              style={{ minWidth: 0, padding: 0, border: 0, borderRadius: 6, background: i === open ? "rgb(20 23 26 / 0.07)" : "transparent", cursor: "pointer" }}
            />
          ))}
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)" }} className="tnum">
        <span>{day(weeks[0].start)}</span>
        <span>{day(weeks[span - 1].start)}</span>
      </div>
      <figcaption role="status" style={{ marginTop: 14, padding: "13px 15px", borderRadius: 10, background: "var(--surface-tint)", fontSize: 15, lineHeight: 1.6, color: "var(--ink)" }}>
        <b>{t("{date} 주", { date: day(picked.start) })}</b>
        {picked.entry ? ` · ${t(TEXTURE_COPY[weekTexture(picked.entry)].name)}` : ` · ${t("기록 없음")}`}
        {picked.entry && (
          <span style={{ display: "block", color: "var(--ink-soft)" }}>
            {AXES.map((axis) => answer(axis, words[picked.entry![axis]])).join(" · ")}
          </span>
        )}
        {picked.started.length > 0 && <span style={{ display: "block", color: "var(--ink-soft)" }}>{t("시작한 제품: {names}", { names: picked.started.join(", ") })}</span>}
      </figcaption>
      <p className="tiny" style={{ marginTop: 8 }}>{t("점이 위에 있을수록 평소보다 심했던 주예요. 세모는 새 제품을 시작한 주예요.")}</p>
    </figure>
  );
}
