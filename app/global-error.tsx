"use client";

// Last-resort boundary for errors thrown in the root layout itself. It replaces
// <html>/<body>, so it must render them and cannot rely on the stylesheet, its tokens or
// the web font: every value below is written out.
import { useEffect } from "react";
import { getLang, t } from "@/lib/i18n/core";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // The layout that sets these two on <html> is what failed.
  const lang = getLang();
  return (
    <html lang={lang === "zh" ? "zh-CN" : lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <body style={{ margin: 0, background: "#ffffff", color: "#14171a", fontFamily: "system-ui, -apple-system, sans-serif", WebkitTextSizeAdjust: "100%" }}>
        <main style={{ boxSizing: "border-box", width: "100%", maxWidth: 560, margin: "0 auto", padding: "74px 20px 56px" }}>
          <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.3, fontWeight: 700 }}>{t("앗, 문제가 생겼어요")}</h1>
          <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6, color: "#3a4046" }}>{t("잠시 후 다시 시도해 주세요.")}</p>
          <button
            type="button"
            onClick={reset}
            style={{ display: "block", boxSizing: "border-box", width: "100%", minHeight: 56, marginTop: 24, padding: "12px 20px", border: 0, borderRadius: 10, background: "#14171a", color: "#ffffff", fontFamily: "inherit", fontSize: 16.5, fontWeight: 700, cursor: "pointer" }}
          >
            {t("다시 시도")}
          </button>
          {/* A full page load, not a client navigation: the router lives in what failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 44, marginTop: 6, fontSize: 14, color: "#5f666c", textUnderlineOffset: 4 }}>{t("처음으로 가기")}</a>
        </main>
      </body>
    </html>
  );
}
