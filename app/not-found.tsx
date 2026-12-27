"use client";

import Link from "next/link";
import { t } from "@/lib/i18n/core";

// 404 for unknown routes: a clear path back to the start instead of Next's bare default.
export default function NotFound() {
  return (
    <main className="page page-top">
      <h1 className="d2">{t("여긴 아무것도 없어요")}</h1>
      <p className="body" style={{ marginTop: 10 }}>{t("찾으시는 페이지가 사라졌거나 주소가 바뀌었어요.")}</p>
      <Link href="/" className="btn btn-ink" style={{ marginTop: 24 }}>{t("처음으로 가기")}</Link>
      <Link href="/survey" className="link link-muted" style={{ width: "100%", justifyContent: "center", marginTop: 6 }}>{t("내 제형 찾기")}</Link>
    </main>
  );
}
