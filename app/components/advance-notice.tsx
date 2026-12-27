"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { useMeasurement } from "@/app/use-measurement";
import { useLanguage } from "@/lib/i18n";
import { getLang, t } from "@/lib/i18n/core";
import { measurementNotice } from "@/lib/measurement";

/** The part of /privacy that holds the off switch. */
export const USAGE_SWITCH_ID = "usage-switch";

/** Says, from the notice day until sending starts, that it will start, and where to refuse. */
export function AdvanceNotice() {
  // On a landing page the server wrote, nothing else re-renders this when the language changes.
  useLanguage();
  const { phase, off } = useMeasurement();
  return phase === "announced" ? <AdvanceNoticeText off={off} /> : null;
}

export function AdvanceNoticeText({ off, onJump }: { off: boolean; onJump?: (event: MouseEvent) => void }) {
  const notice = measurementNotice();
  if (!notice) return null;
  const lang = getLang();
  const date = new Intl.DateTimeFormat(lang, { month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(notice.startsAt);
  return (
    <aside data-testid="advance-notice" lang={lang === "zh" ? "zh-Hans" : lang} dir={lang === "ar" ? "rtl" : "ltr"} style={{ marginTop: 24, padding: "14px 16px 6px", borderRadius: 12, background: "var(--surface-tint)" }}>
      <p className="body">{t("{date}부터 테스트를 끝까지 하는지 세려고 이용 기록 일부를 서버로 보내요. 이용 기록에 사진과 답변은 넣지 않아요.", { date })}</p>
      {off ? (
        <p className="body" style={{ margin: "8px 0", fontWeight: 600 }}>{t("이 브라우저에서는 꺼 두었어요.")}</p>
      ) : (
        <Link href={`/privacy#${USAGE_SWITCH_ID}`} className="link" onClick={onJump}>{t("미리 끄기")}</Link>
      )}
    </aside>
  );
}
