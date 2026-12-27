import Link from "next/link";
import { commerceOutHref } from "@/lib/commerce";
import { enText, type Guide } from "@/lib/guides";
import { SKUS } from "@/lib/skus";

/**
 * The served body of a guide page. A SERVER component with no "use client" and
 * no `t()`: the whole point of an indexable page is that the text is in the
 * first HTML response, so it is read with JavaScript disabled in
 * `tests/e2e/guide-pages.regression-33.spec.ts`. Every string comes from
 * `lib/guides.ts` or, through `enText()`, from the English dictionary.
 *
 * The body is English in every locale, but it renders inside `LanguageProvider`,
 * which writes `document.documentElement.lang`/`dir` from the visitor's SAVED
 * language, and app/globals.css picks the font, the heading sizes and the line
 * breaking from `html[lang]`. So a returning visitor who had picked Arabic or
 * Japanese got Latin prose laid out right to left, in a CJK face, at other
 * sizes. `lang`/`dir` on this root fix direction and what a screen reader is
 * told; `root` and the heading styles below state the English values inline,
 * because no rule in the stylesheet can be keyed on this element alone. For the
 * same reason there is no <ArrowIcon> here: it mirrors itself under
 * `html[dir="rtl"]`. `tests/e2e/guide-ltr-in-rtl-chrome.regression-34.spec.ts`
 * holds the geometry identical under all five languages.
 *
 * The shop link is the web search for every reader. `lib/shop-link.ts` orders
 * shops by the app's language, which would need the client and would change this
 * page after hydration; the search is what it puts first for English. It is not
 * an affiliate link in either state of the switch (`commerce-disclosure.tsx`),
 * so the no-commission sentence above it always holds.
 */
export function GuideView({ guide }: { guide: Guide }) {
  return (
    <main lang="en" dir="ltr" className="page page-top" style={root}>
      <h1 className="d2" style={title}>{guide.h1}</h1>
      {guide.lede.map((line) => (
        <p key={line} className="body" style={{ marginTop: 12 }}>{line}</p>
      ))}

      <h2 className="d2" style={heading}>{guide.lookForHeading}</h2>
      <p className="body" style={{ marginTop: 10 }}>{guide.lookForIntro}</p>
      <ul style={{ listStyle: "disc", margin: "18px 0 0", paddingInlineStart: 18 }}>
        {guide.lookFor.map((entry) => (
          <li key={entry.role} style={{ marginBottom: 14, fontSize: 16, lineHeight: 1.5, color: "var(--ink)" }}>
            <b style={{ fontWeight: 700 }}>{`${entry.role}:`}</b>
            <span>{` ${entry.concernLine}`}</span>
            <span className="small" style={{ display: "block", marginTop: 3 }}>{entry.ingredientLine}</span>
          </li>
        ))}
      </ul>

      <h2 className="d2" style={heading}>{guide.rowsHeading}</h2>
      <p className="body" style={{ marginTop: 10 }}>{guide.rowsIntro}</p>
      <div style={{ marginTop: 24 }}>
        {guide.rows.map((row, i) => (
          <article key={row.id} data-guide-row={row.id} style={{ padding: i ? "24px 0" : "0 0 24px", borderTop: i ? "1px solid var(--line)" : undefined }}>
            <div style={{ display: "grid", gridTemplateColumns: "104px 1fr", gap: 16, alignItems: "center" }}>
              {/* A render of the product's texture, not its pack shot, so it is decorative. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={SKUS.find((sku) => sku.id === row.id)?.image} alt="" width={440} height={440} loading={i ? "lazy" : "eager"} style={{ width: 104, height: 104, borderRadius: 12, objectFit: "cover" }} />
              <div style={{ minWidth: 0 }}>
                <p className="small" style={{ fontWeight: 600 }}>{row.brand}</p>
                <h3 className="d3" style={{ ...name, marginTop: 2 }}>{row.name}</h3>
                <p className="small" style={{ marginTop: 5 }}>{row.volume ? `${row.price} · ${row.volume}` : row.price}</p>
              </div>
            </div>
            <p className="body" style={{ marginTop: 14 }}>{row.why}</p>
            <dl style={{ margin: "12px 0 0", fontSize: 14.5, lineHeight: 1.5 }}>
              <Field label="Listed for" value={row.listedFor.join(", ")} />
              <Field label="Ingredients" value={row.ingredients.map((ing) => `${ing.inci} (${ing.roles.join(", ").toLowerCase()})`).join("; ")} />
              <Field label="Catalogue tags" value={row.highlights.join(", ")} />
              <Field label="Free of" value={row.freeOf.join(", ")} />
            </dl>
            <p className="tiny" style={{ marginTop: 14 }}>{enText("웹 검색 결과로 이동하는 링크예요. ARU는 이 링크로 수수료를 받지 않아요.")}</p>
            <a
              href={commerceOutHref(row.id, "global-search", "guide")}
              target="_blank"
              rel="noopener noreferrer nofollow"
              data-guide-shop
              aria-label={`${enText("파는 곳 찾아보기")}: ${row.name}`}
              className="btn btn-line btn-sm"
              style={{ ...label, marginTop: 8 }}
            >
              {enText("파는 곳 찾아보기")}
            </a>
          </article>
        ))}
      </div>
      <p className="small">{enText("제품 옆 이미지는 제형을 표현한 그림이에요. 실제 색과 포장은 판매처에서 확인해 주세요.")}</p>
      <p className="small" style={{ marginTop: 8 }}>{guide.priceNote}</p>

      <h2 className="d2" style={heading}>Which one is yours</h2>
      <p className="body" style={{ marginTop: 10 }}>{guide.handoff}</p>
      <Link href="/survey" data-guide-cta="survey" className="btn btn-ink" style={{ ...label, marginTop: 20 }}>{enText("내 제형 찾기")}</Link>
      <Link href="/scan" data-guide-cta="scan" className="link" style={{ width: "100%", justifyContent: "center", marginTop: 4 }}>{enText("카메라로 피부 보기")}</Link>

      <hr className="rule" style={{ marginTop: 40 }} />
      <p className="small" style={{ marginTop: 18 }}>{guide.provenance}</p>
      <p className="small" style={{ marginTop: 6 }}>
        {"Another guide: "}
        <Link href={guide.otherGuide.path} data-guide-cross-link className="link" style={{ fontSize: 14 }}>{guide.otherGuide.label}</Link>
      </p>
    </main>
  );
}

function Field({ label: term, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "108px 1fr", gap: 12, padding: "5px 0" }}>
      <dt style={{ fontWeight: 600, color: "var(--ink)" }}>{term}</dt>
      <dd style={{ margin: 0, minWidth: 0, color: "var(--text-muted)" }}>{value}</dd>
    </div>
  );
}

// What app/globals.css gives html[lang="en"], for every property another language changes.
const root: React.CSSProperties = {
  fontFamily: '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
  wordBreak: "keep-all",
  lineBreak: "auto",
};
const title: React.CSSProperties = { fontSize: "clamp(27px, 7.6vw, 36px)", lineHeight: 1.24, letterSpacing: "-0.03em", wordBreak: "keep-all", textWrap: "balance" };
const heading: React.CSSProperties = { ...title, fontSize: "clamp(24px, 6.7vw, 30px)", marginTop: 48 };
const name: React.CSSProperties = { fontSize: 19, lineHeight: 1.36, letterSpacing: "-0.018em", wordBreak: "keep-all", textWrap: "balance" };
const label: React.CSSProperties = { letterSpacing: "-0.01em", wordBreak: "keep-all" };
