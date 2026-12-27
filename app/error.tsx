"use client";

// Route-segment error boundary. Catches render/runtime errors in any page so a
// single broken screen never leaves the user on a blank white page. `reset()`
// re-renders the segment; the home link is the always-available escape hatch.
import Link from "next/link";
import { useEffect } from "react";
import { t } from "@/lib/i18n/core";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="page page-top">
      {/* The e2e specs look for this heading to tell that a page fell in here. */}
      <h1 className="d2">{t("앗, 잠깐 멈췄어요")}</h1>
      <p className="body" style={{ marginTop: 10 }}>{t("잠시 후 다시 시도해 주세요.")}</p>
      <button type="button" className="btn btn-ink" onClick={reset} style={{ marginTop: 24 }}>{t("다시 시도")}</button>
      <Link href="/" className="link link-muted" style={{ width: "100%", justifyContent: "center", marginTop: 6 }}>{t("처음으로 가기")}</Link>
    </main>
  );
}
