import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckIcon } from "@/app/components/brand";
import { FriendNote } from "@/app/components/friend-note";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { TypeCta } from "@/app/components/type-cta";
import { isLang } from "@/lib/i18n/core";
import { tIn } from "@/lib/i18n/server";
import { sharedShelf, typePath } from "@/lib/share-type";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import { axesOf, isTextureKey, TEXTURE_KEYS } from "@/lib/texture-type";
import { allTypePages, typeAlternates, typeOgImage } from "@/lib/type-pages";

export const dynamicParams = false;

export function generateStaticParams() {
  return allTypePages();
}

type Params = { params: Promise<{ lang: string; key: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang, key } = await params;
  if (!isLang(lang) || !isTextureKey(key)) return {};
  const copy = TEXTURE_COPY[key];
  const title = tIn(lang, "{name} 피부: {line}", { name: tIn(lang, copy.name), line: tIn(lang, copy.line) });
  const description = tIn(lang, copy.body);
  const path = typePath(lang, key);
  const image = typeOgImage(lang, key);
  return {
    title: `${title} | ARU`,
    description,
    alternates: { canonical: path, languages: typeAlternates(key) },
    robots: { index: true, follow: true },
    openGraph: { title, description, url: path, siteName: "ARU", type: "website", images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function TypePage({ params }: Params) {
  const { lang, key } = await params;
  if (!isLang(lang) || !isTextureKey(key)) notFound();
  const say = (text: string, vars?: Record<string, string | number>) => tIn(lang, text, vars);
  const copy = TEXTURE_COPY[key];
  const axes = axesOf(key);
  const others = TEXTURE_KEYS.filter((other) => other !== key);
  // The types that could share the most of a bathroom shelf with this one.
  const partners = others
    .map((other) => ({ other, n: sharedShelf(key, other).shared.length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);

  return (
    <main lang={lang === "zh" ? "zh-Hans" : lang} dir={lang === "ar" ? "rtl" : "ltr"} className="type-page">
      <section className="under-header" style={{ background: texBg(key), overflow: "hidden" }}>
        <div className="page" style={{ paddingTop: 12, paddingBottom: 22 }}>
          <FriendNote typeKey={key} lang={lang} fallback={say("여덟 가지 피부 제형 중에서")} friend={say("친구의 피부는")} />
          <h1 className="d1">{say(copy.name)}</h1>
          <p style={{ margin: "10px 0 0", fontSize: 18, lineHeight: 1.45, color: "var(--ink)" }}>{say(copy.line)}</p>
          <TextureImage k={key} eager style={{ width: "min(86%, 400px)", margin: "0 auto 4px" }} />
          <TypeCta
            quiz={{ label: say("나는 어떤 제형일까?"), note: say("질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요.") }}
            compare={{ label: say("우리 둘 비교하기"), note: say("둘이 하나만 사도 되는 제품 종류를 알려드려요.") }}
          />
        </div>
      </section>

      <div className="page" style={{ paddingTop: 28, paddingBottom: 0 }}>
        <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 6em), 1fr))", gap: 10, margin: 0 }}>
          {AXES.map((axis) => (
            <div key={axis} style={{ borderTop: "2px solid var(--ink)", paddingTop: 10 }}>
              <dt className="small">{say(AXIS_COPY[axis].label)}</dt>
              <dd style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 700, color: "var(--ink)" }}>{say(axes[axis] ? AXIS_COPY[axis].high : AXIS_COPY[axis].low)}</dd>
            </div>
          ))}
        </dl>
        <p className="body" style={{ marginTop: 24 }}>{say(copy.body)}</p>

        <h2 className="d3" style={{ marginTop: 36 }}>{say("이런 걸 찾아보세요")}</h2>
        <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
          {copy.likes.map((like) => (
            <li key={like} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 42, fontSize: 16.5, fontWeight: 600 }}>
              <CheckIcon size={20} /> {say(like)}
            </li>
          ))}
        </ul>
        <p className="body" style={{ marginTop: 10 }}>{say(copy.skip)}</p>
        <p className="body">{say(copy.tip)}</p>

        <h2 className="d2" style={{ marginTop: 52 }}>{say("화장대를 같이 쓰기 좋은 사이")}</h2>
        <p className="body" style={{ marginTop: 8 }}>{say("클렌저부터 마스크팩까지 6가지 중에서 하나만 사도 되는 개수예요. 윤기, 당김, 반응이 서로 다른 단계는 뺐어요.")}</p>
        <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
          {partners.map(({ other, n }) => (
            <li key={other}>
              <Link href={typePath(lang, other)} style={{ display: "grid", gridTemplateColumns: "64px 1fr auto", alignItems: "center", gap: 14, padding: "10px 0", borderBottom: "1px solid var(--line)", color: "var(--ink)", textDecoration: "none" }}>
                <span style={{ background: texBg(other), borderRadius: 8, overflow: "hidden" }}><TextureImage k={other} small /></span>
                <span style={{ fontSize: 17, fontWeight: 700 }}>{say(TEXTURE_COPY[other].name)}</span>
                <span className="tnum" dir="ltr" style={{ fontSize: 17 }}>{n}/6</span>
              </Link>
            </li>
          ))}
        </ul>

        <h2 className="d2" style={{ marginTop: 52 }}>{say("다른 제형도 볼까요?")}</h2>
      </div>
      <ul className="type-grid">
        {others.map((other) => (
          <li key={other} style={{ background: texBg(other) }}>
            <Link href={typePath(lang, other)} prefetch={false}>
              <TextureImage k={other} small />
              <b>{say(TEXTURE_COPY[other].name)}</b>
            </Link>
          </li>
        ))}
      </ul>
      <div className="page" style={{ paddingTop: 28 }}>
        <Link href="/survey" className="btn btn-ink">{say("내 제형 찾기")}</Link>
        <p className="small" style={{ marginTop: 24 }}>{say("화장품을 고를 때 참고하는 취향 분류예요. 피부 질환을 진단하지 않아요.")}</p>
        <Link href="/privacy" className="link link-muted">{say("개인정보와 동의")}</Link>
      </div>
    </main>
  );
}
