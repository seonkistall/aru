"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n/core";

/**
 * What is left in a browser that will not open the camera, such as the one an app opens links
 * in: the questions, which work anywhere, or this page's address for a browser that will.
 */
export function WithoutCamera({ onRetry }: { onRetry?: () => void }) {
  const [copy, setCopy] = useState<{ address: string; done: boolean } | null>(null);
  const copyAddress = async () => {
    const address = `${window.location.origin}/scan`;
    setCopy({ address, done: await copyText(address) });
  };

  return (
    <div className="stack" style={{ marginTop: 28, gap: 8 }}>
      <Link href="/survey" className="btn btn-ink">{t("카메라 없이 질문 5개로 시작하기")}</Link>
      <button type="button" className="btn btn-line" onClick={() => void copyAddress()}>{t("이 페이지 주소 복사하기")}</button>
      <p role="status" className="small" style={{ margin: 0, textAlign: "center" }}>
        {copy?.done && t("주소를 복사했어요. Safari나 Chrome의 주소창에 붙여 넣어 주세요.")}
        {copy && !copy.done && (
          <>
            {t("이 브라우저에서는 복사가 안 돼요. 아래 주소를 길게 눌러 복사해 주세요.")}
            <span dir="ltr" style={{ display: "block", marginTop: 4, fontWeight: 600, overflowWrap: "anywhere", userSelect: "all", WebkitUserSelect: "all" }}>{copy.address}</span>
          </>
        )}
      </p>
      {onRetry && <button type="button" className="link" style={{ justifyContent: "center" }} onClick={onRetry}>{t("다시 시도")}</button>}
    </div>
  );
}

/**
 * For a camera that is open for 15 seconds without a photo: light or framing never passes, which
 * keeps the photo button off, or the photo is refused each time. Nothing else on that screen leads
 * on. Once shown it stays: a good reading would otherwise put the photo button under the finger.
 */
export function QuestionsInstead({ blocked }: { blocked: boolean }) {
  const [waited, setWaited] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 15_000);
    return () => clearTimeout(timer);
  }, []);
  if (waited && blocked && !shown) setShown(true);
  return shown && <Link href="/survey" className="link" style={{ display: "flex", justifyContent: "center", marginBottom: -6 }}>{t("카메라 없이 질문 5개로 시작하기")}</Link>;
}
