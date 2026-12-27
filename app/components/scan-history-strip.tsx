"use client";

// Compact "my history" strip (MAU re-engagement) — shows recent scans as small
// bars so a returning user sees their skin trend. Reads on-device history after
// mount; renders nothing until there are at least 2 scans to compare.
import { useEffect, useState } from "react";
import { getScanHistory, type ScanHistoryEntry } from "@/lib/scan-history";
import { getLang, t } from "@/lib/i18n/core";

export function ScanHistoryStrip() {
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);

  useEffect(() => {
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setHistory(getScanHistory());
  }, []);

  if (history.length < 2) return null;
  const recent = history.slice(-6);

  // Label from the stored timestamp, not the array index — a same-day scan reads
  // "오늘" and a stale newest scan ages correctly.
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const dayLabel = (ts: number) => {
    const day = new Date(ts);
    day.setHours(0, 0, 0, 0);
    const days = Math.round((startOfToday.getTime() - day.getTime()) / 86400000);
    return days <= 0 ? t("오늘") : new Intl.RelativeTimeFormat(getLang(), { numeric: "auto", style: "narrow" }).format(-days, "day");
  };

  return (
    <section style={wrap}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
        <h2 className="d3">{t("촬영 기록")}</h2>
        <span style={{ fontSize: 14, color: "var(--text-muted)" }}>{t("최근 {n}회 촬영", { n: recent.length })}</span>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", height: 62 }}>
        {recent.map((entry) => {
          const overall = Math.max(entry.oil, entry.redness, entry.pores); // 0-2
          const h = 14 + overall * 13;
          const level = [t("잔잔"), t("보통"), t("뚜렷")][overall];
          return (
            <div key={entry.ts} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
              <div role="img" aria-label={t("{day}, 신호 {level}", { day: dayLabel(entry.ts), level })} style={{ width: "100%", maxWidth: 26, height: h, borderRadius: 5, background: "var(--ink)" }} />
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{dayLabel(entry.ts)}</span>
            </div>
          );
        })}
      </div>
      <p style={{ fontSize: 14, color: "var(--text-muted)", marginTop: 10 }}>{t("막대가 낮을수록 신호가 잔잔해요 · 참고용 흐름이에요")}</p>
    </section>
  );
}

const wrap: React.CSSProperties = { marginTop: 40 };
