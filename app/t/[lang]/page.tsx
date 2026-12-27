import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdvanceNotice } from "@/app/components/advance-notice";
import { ArrowIcon } from "@/app/components/brand";
import { HomeView } from "@/app/components/home-view";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { isLang } from "@/lib/i18n/core";
import { tIn } from "@/lib/i18n/server";
import { typePath } from "@/lib/share-type";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { TEXTURE_KEYS } from "@/lib/texture-type";
import { langAlternates, langOgImage, langPath, TYPE_PAGE_LANGS } from "@/lib/type-pages";

export const dynamicParams = false;

export function generateStaticParams() {
  return TYPE_PAGE_LANGS.map((lang) => ({ lang }));
}

type Params = { params: Promise<{ lang: string }> };

const TITLE = "내 피부는 어떤 제형일까?";
const PITCH = "질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요.";

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const title = tIn(lang, TITLE);
  const description = tIn(lang, PITCH);
  const path = langPath(lang);
  const image = langOgImage(lang);
  return {
    title: `${title} | ARU`,
    description,
    alternates: { canonical: path, languages: langAlternates() },
    robots: { index: true, follow: true },
    openGraph: { title, description, url: path, siteName: "ARU", type: "website", images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/** Where a post in one language lands: the home page's offer, written for that language on the server. */
export default async function LanguageEntryPage({ params }: Params) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const say = (text: string) => tIn(lang, text);

  return (
    <main lang={lang === "zh" ? "zh-Hans" : lang} dir={lang === "ar" ? "rtl" : "ltr"} className="type-page">
      <HomeView />
      <section className="under-header" style={{ background: texBg("dew"), overflow: "hidden" }}>
        <div className="page" style={{ paddingTop: 12, paddingBottom: 22 }}>
          <h1 className="d1">{say(TITLE)}</h1>
          <TextureImage k="dew" eager style={{ width: "min(86%, 400px)", margin: "0 auto 4px" }} />
          <Link href="/survey" data-primary-action="quiz" className="btn btn-ink">
            {say("내 제형 찾기")} <ArrowIcon size={20} />
          </Link>
          <p style={{ margin: "10px 0 0", fontSize: 14.5, textAlign: "center", color: "var(--ink)" }}>{say(PITCH)}</p>
        </div>
      </section>

      <div className="page" style={{ paddingTop: 44, paddingBottom: 0 }}>
        <h2 className="d2">{say("여덟 가지 제형")}</h2>
        <p className="body" style={{ marginTop: 10 }}>{say("윤기, 당김, 반응. 세 가지를 조합해서 이름을 붙였어요. 더 좋은 타입은 없어요.")}</p>
        <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
          {TEXTURE_KEYS.map((key) => (
            <li key={key}>
              <Link href={typePath(lang, key)} prefetch={false} style={{ display: "grid", gridTemplateColumns: "72px 1fr", alignItems: "center", gap: 14, padding: "10px 0", borderBottom: "1px solid var(--line)", color: "var(--ink)", textDecoration: "none" }}>
                <span style={{ background: texBg(key), borderRadius: 8, overflow: "hidden" }}><TextureImage k={key} small /></span>
                <span>
                  <b style={{ display: "block", fontSize: 17 }}>{say(TEXTURE_COPY[key].name)}</b>
                  <span className="small">{say(TEXTURE_COPY[key].line)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/survey" className="btn btn-ink" style={{ marginTop: 28 }}>{say("내 제형 찾기")}</Link>
        <AdvanceNotice />
        <p className="small" style={{ marginTop: 24 }}>{say("화장품을 고를 때 참고하는 취향 분류예요. 피부 질환을 진단하지 않아요.")}</p>
        <Link href="/privacy" className="link link-muted">{say("개인정보와 동의")}</Link>
      </div>
    </main>
  );
}
