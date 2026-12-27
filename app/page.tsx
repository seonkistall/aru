"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdvanceNotice } from "./components/advance-notice";
import { ReturnPanel } from "./components/return-panel";
import { MoodFromLink } from "./components/mood-from-link";
import { useFunnelPageView } from "./use-funnel-page-view";
import { useOnReturn } from "./use-on-return";
import { TextureImage, texBg } from "./components/texture-image";
import { ArrowIcon } from "./components/brand";
import { TEXTURE_KEYS, type TextureKey } from "@/lib/texture-type";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { loadLastResult, type LastResult } from "@/lib/last-result";
import { typePath } from "@/lib/share-type";
import { getLang, t } from "@/lib/i18n/core";

export default function Home() {
  useFunnelPageView("home_viewed");
  const [shown, setShown] = useState<TextureKey>("dew");
  const [last, setLast] = useState<LastResult | null>(null);

  useEffect(() => {
    // Device storage is client-only, so the first paint is always the first-visit page.
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setLast(loadLastResult());
  }, []);
  // The test may have been taken again in another tab since.
  useOnReturn(() => setLast(loadLastResult()));

  return (
    <main className={last ? "with-tabbar" : undefined} style={{ paddingBottom: last ? undefined : 48 }}>
      {last ? <ReturnPanel last={last} /> : <Hero shown={shown} onShow={setShown} />}

      <div className="page">
        <MoodFromLink />

        <section style={section}>
          <h2 className="d2">{t("여덟 가지 제형")}</h2>
          <p className="body" style={{ marginTop: 10 }}>{t("윤기, 당김, 반응. 세 가지를 조합해서 이름을 붙였어요. 더 좋은 타입은 없어요.")}</p>
          <ul className="type-grid" style={{ marginInline: "calc(var(--gutter) * -1)" }}>
            {TEXTURE_KEYS.map((key) => (
              <li key={key} style={{ background: texBg(key) }}>
                <Link href={typePath(getLang(), key)} prefetch={false}>
                  <TextureImage k={key} small />
                  <b>{t(TEXTURE_COPY[key].name)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section style={section}>
          <h2 className="d2">{t("일주일에 한 번, 10초면 기록돼요")}</h2>
          <p className="body" style={{ marginTop: 10 }}>{t("세 번 누르면 이번 주 피부가 기록돼요. 제품을 시작한 날도 함께 남아서, 바꾼 뒤에 어땠는지 되짚어 볼 수 있어요.")}</p>
          <WeekPreview />
          <Link href="/log" className="link" style={{ marginTop: 8 }}>{t("기록 시작하기")}</Link>
        </section>

        <section style={section}>
          <h2 className="d2">{t("카메라 촬영은 선택이에요")}</h2>
          <p className="body" style={{ marginTop: 10 }}>{t("얼굴을 맞추면 밝기와 얼굴 위치를 확인한 뒤 촬영해요. 유분, 붉은기, 결을 기기 안에서 읽고, 나중에 다시 찍어 비교할 수 있어요.")}</p>
          <p className="small" style={{ marginTop: 8 }}>{t("사진은 기기에서 확인하고, 동의 없이 저장하지 않아요.")}</p>
          <Link href="/scan" className="btn btn-line" style={{ marginTop: 18 }}>{t("카메라로 피부 보기")}</Link>
        </section>

        <section style={section}>
          <h2 className="d2">{t("추천 순위는 팔지 않아요")}</h2>
          <p className="body" style={{ marginTop: 10 }}>{t("제품 순서는 내 답변, 카메라로 본 내용, 제품 정보로만 정해요. 판매처 링크로 수수료를 받는지도 링크 바로 위에 적어 둬요.")}</p>
        </section>

        {/* The only crawler-reachable links to the two guide pages. The paths and labels are
            literals so this page does not pull the guide builder and its catalogue into the
            landing bundle; tests/guides.test.ts holds them against lib/guides.ts. */}
        <section data-testid="guide-links" lang="en" dir="ltr" style={{ ...section, paddingBottom: 8 }}>
          <h2 className="d3">Guides in English</h2>
          <Link href="/guide/serum-for-combination-skin" className="link" style={{ display: "flex" }}>Serums for combination skin</Link>
          <Link href="/guide/toner-for-oily-skin" className="link" style={{ display: "flex" }}>Toners for oily skin</Link>
        </section>

        <AdvanceNotice />
        <hr className="rule" />
        <footer style={{ paddingTop: 18 }}>
          <p className="small">{t("ARU는 화장품 고르기를 돕는 앱이에요. 피부 질환을 진단하지 않아요.")}</p>
          <Link href="/privacy" className="link link-muted">{t("개인정보와 동의")}</Link>
        </footer>
      </div>
    </main>
  );
}

const section: React.CSSProperties = { padding: "56px 0 0" };

/** One full block of colour with the texture running off it. Tapping a swatch changes the
 *  block; nothing moves on its own. */
function Hero({ shown, onShow }: { shown: TextureKey; onShow: (key: TextureKey) => void }) {
  return (
    <section className="under-header" style={{ background: texBg(shown), transition: "background-color .35s ease", overflow: "hidden" }}>
      <div className="hero-grid">
        <div className="hero-copy">
          <h1 className="d1">{t("내 피부는 어떤 제형일까?")}</h1>
          <p style={{ fontSize: 17, lineHeight: 1.55, marginTop: 14, color: "var(--ink)", maxWidth: 420 }}>{t("질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요.")}</p>
        </div>
        <div className="hero-art">
          <TextureImage key={shown} k={shown} eager style={{ animation: "aru-press .5s cubic-bezier(.2,.7,.2,1)" }} />
        </div>
        <div className="hero-act">
          <p aria-live="polite" style={{ fontSize: 15, lineHeight: 1.45, color: "var(--ink)", minHeight: 44 }}>
            <b>{t(TEXTURE_COPY[shown].name)}</b>
            <br />
            {t(TEXTURE_COPY[shown].line)}
          </p>
          <div role="group" aria-label={t("제형 미리 보기")} className="swatches">
            {TEXTURE_KEYS.map((key) => (
              <button key={key} type="button" aria-pressed={key === shown} aria-label={t(TEXTURE_COPY[key].name)} onClick={() => onShow(key)} style={{ background: texBg(key) }}>
                <TextureImage k={key} small eager={key === "dew"} />
              </button>
            ))}
          </div>
          <Link href="/survey" data-primary-action="quiz" className="btn btn-ink">
            {t("내 제형 찾기")} <ArrowIcon size={20} />
          </Link>
          <Link href="/scan" className="link" style={{ justifyContent: "center", width: "100%" }}>{t("카메라로 피부 보기")}</Link>
        </div>
      </div>
    </section>
  );
}

/** What six weeks of the log look like. Labelled as an example, because it is one. */
function WeekPreview() {
  // No trend on purpose: a row that ends calmer than it began reads as a before and after.
  const weeks: TextureKey[] = ["dew", "foam", "dew", "watergel", "dew", "dew"];
  return (
    <figure style={{ margin: "22px 0 0" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 4 }} aria-hidden>
        {weeks.map((key, i) => (
          <div key={i} style={{ background: texBg(key), overflow: "hidden", aspectRatio: "1 / 1.5", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
            <TextureImage k={key} small />
          </div>
        ))}
      </div>
      <figcaption className="tiny" style={{ marginTop: 8 }}>{t("예시 화면이에요. 한 칸이 한 주예요.")}</figcaption>
    </figure>
  );
}
