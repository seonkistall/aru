import { useState, type ReactNode } from "react";
import { CheckIcon } from "@/app/components/brand";
import { getLang, t } from "@/lib/i18n/core";
import type { Spot } from "@/lib/face-map";
import { localizedNarrative, type SkinReads } from "@/lib/skin";
import { FacePhoto } from "./face-photo";
import type { FaceShot } from "./face-shot";

const LOCALES: Record<string, string> = { ko: "ko-KR", en: "en-US", ja: "ja-JP", zh: "zh-CN", ar: "ar" };

/** What the photo showed, right after it was read. The headline is the screen's h1. What to do
 *  with it (`children`) comes before the readings one by one. `used` is whether anything in the
 *  photo will move the picks, and null when no picks follow: it is somebody else's, or a
 *  partner's study. */
export function ResultCard({ reads, used, face = null, point = null, children }: { reads: SkinReads; used: boolean | null; face?: FaceShot | null; point?: Spot | null; children?: ReactNode }) {
  // The moment this reading was shown, held for the card's life: read in the render body it
  // moved with every re-render of /scan, so one after midnight re-dated the reading. A new
  // scan unmounts this card (the result phase ends), so each reading gets its own.
  const [now] = useState(() => new Date());
  const locale = LOCALES[getLang()] ?? "ko-KR";
  const dateLine = now.toLocaleDateString(locale, { year: "numeric", month: "2-digit", day: "2-digit" });
  const timeLine = now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const rows: { label: string; value: string; level?: number; note?: string }[] = [
    { label: "유분", value: reads.oil.value, level: reads.oil.level },
    { label: "모공/결", value: reads.pores.value, level: reads.pores.level },
    { label: "붉은기", value: reads.redness.value, level: reads.redness.level },
    { label: "전반", value: reads.overall.value },
    ...(reads.extras ?? []).map((extra) => ({ label: extra.label, value: extra.value, note: t(extra.note) })),
  ];

  return (
    <div style={{ animation: "aru-rise .4s ease both" }}>
      {face && <FacePhoto face={face} reads={reads} point={point} />}
      <p className="small tnum" style={{ marginBottom: 6 }}>{dateLine} · {timeLine}</p>
      <h1 className="d2" style={{ whiteSpace: "pre-line" }}>{t(reads.headline)}</h1>
      <p className="body" style={{ marginTop: 10 }}>{localizedNarrative(reads)}</p>
      {reads.retakeRecommended && used !== null && <p className="small" style={{ marginTop: 12 }}>{t("촬영 조건이 부족해서 이번 사진은 추천에 쓰지 않을게요. 다시 찍으면 함께 볼 수 있어요.")}</p>}
      {reads.retakeReasons.length > 0 && (
        <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, fontSize: 14.5, lineHeight: 1.55, color: "var(--alert)" }}>
          {reads.retakeReasons.map((reason) => (
            <li key={reason}>{t(reason)}</li>
          ))}
        </ul>
      )}
      {children}

      <dl style={{ margin: "32px 0 0", borderTop: "1px solid var(--line)" }}>
        {rows.map((row) => (
          <div key={row.label} style={{ display: "grid", gridTemplateColumns: "1fr auto", columnGap: 10, padding: "11px 0", borderBottom: "1px solid var(--line)" }}>
            <dt style={{ fontSize: 15, lineHeight: 1.5, color: "var(--ink)" }}>{t(row.label)}</dt>
            <dd style={{ margin: 0, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, fontSize: 15, lineHeight: 1.5, fontWeight: 700, color: "var(--ink)", textAlign: "end" }}>
              {t(row.value)}
              {row.level !== undefined && <Steps level={row.level} />}
            </dd>
            {row.note && <dd className="small" style={{ gridColumn: "1 / -1", marginTop: 2 }}>{row.note}</dd>}
          </div>
        ))}
      </dl>
      {/* No figure for how sure this is: `reads.confidence` is how far the three readings sit from
          their own cut points, and nobody has measured how often they are right. */}
      {used !== null && !reads.retakeRecommended && <p className="small" style={{ marginTop: 12 }}>{used ? t("촬영 조건이 좋아서 추천에도 함께 반영할게요.") : t("사진에서 뚜렷하게 보이는 항목이 적어서 내 답변을 중심으로 살펴볼게요.")}</p>}

      <details style={{ marginTop: 4 }}>
        <summary style={{ minHeight: "var(--tap-min)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 15, fontWeight: 600, color: "var(--ink)" }}>
          {t("측정 환경")}
          <span className="aru-details-marker" aria-hidden />
        </summary>
        <ul style={{ listStyle: "none", margin: 0, padding: "2px 0 6px" }}>
          {reads.signals.map((signal) => (
            <li key={signal.label} style={{ display: "flex", gap: 8, fontSize: 14, lineHeight: 1.5, padding: "3px 0", color: "var(--ink-soft)" }}>
              <span aria-hidden style={{ width: 16, display: "inline-flex", justifyContent: "center", alignItems: "center", height: "1.5em", fontWeight: 700, color: signal.ok ? "var(--success)" : "var(--alert)" }}>
                {signal.ok ? <CheckIcon size={16} /> : "!"}
              </span>
              <span>{t(signal.label)} · {t(signal.detail)}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** Which of the three levels a reading fell in; the word beside it says the same. */
function Steps({ level }: { level: number }) {
  return (
    <span aria-hidden style={{ display: "inline-flex", gap: 2, flexShrink: 0 }}>
      {[0, 1, 2].map((i) => (
        <span key={i} style={{ width: 10, height: 6, borderRadius: 2, background: i <= level ? "var(--ink)" : "var(--line)" }} />
      ))}
    </span>
  );
}
