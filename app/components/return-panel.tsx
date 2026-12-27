"use client";

// The landing page for someone who has a result on this device. It replaces the
// first-visit hero, so the way back in is the first thing on the screen.
import Link from "next/link";
import { useEffect, useState } from "react";
import { currentType } from "@/lib/current-type";
import type { LastResult } from "@/lib/last-result";
import { getSkinLog, loggedThisWeek, weekTexture, withCurrentType } from "@/lib/skin-log";
import { textureType } from "@/lib/texture-type";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { TextureImage, texBg } from "./texture-image";
import { useOnReturn } from "@/app/use-on-return";
import { t } from "@/lib/i18n/core";

export function ReturnPanel({ last }: { last: LastResult }) {
  // The type /report and /log go by, which counts a photo taken in this tab.
  const read = () => {
    const type = currentType() ?? textureType(last.survey, last.scan).key;
    return { type, thisWeek: loggedThisWeek(withCurrentType(getSkinLog(), Date.now(), type), Date.now()) };
  };
  const [week, setWeek] = useState(read);
  useEffect(() => {
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setWeek(read());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the saved result changes
  }, [last]);
  // An installed app opens here and can be left open for weeks.
  useOnReturn(() => setWeek(read()));

  const { type, thisWeek } = week;
  const shown = thisWeek ? weekTexture(thisWeek) : type;
  return (
    <section data-testid="return-banner" className="under-header" style={{ background: texBg(shown), overflow: "hidden" }}>
      <div className="page" style={{ position: "relative", paddingBottom: 26, paddingTop: 10 }}>
        <p style={{ fontSize: 15, fontWeight: 600, color: "var(--ink)", margin: 0 }}>{thisWeek ? t("이번 주 내 피부") : t("내 제형")}</p>
        <h1 className="d1" style={{ marginTop: 4 }}>{t(TEXTURE_COPY[shown].name)}</h1>
        <p style={{ fontSize: 16, lineHeight: 1.5, color: "var(--ink)", margin: "8px 0 0" }}>{t(TEXTURE_COPY[shown].line)}</p>
        {/* Gives way on a short screen, so both buttons stay above the tab bar. */}
        <TextureImage k={shown} eager style={{ width: "min(84%, 380px, 100svh - 392px)", minWidth: 110, margin: "4px auto 8px" }} />
        <div className="stack" style={{ gap: 8 }}>
          {thisWeek ? (
            <Link href="/report" data-primary-action="report" className="btn btn-ink">{t("내 결과 보기")}</Link>
          ) : (
            <>
              <Link href="/log" data-primary-action="log" className="btn btn-ink">{t("이번 주 피부 기록하기")}</Link>
              <Link href="/report" className="btn btn-paper">{t("내 결과 보기")}</Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
