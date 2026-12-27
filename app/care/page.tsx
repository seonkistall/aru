"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { careSummary, clinicLinks, productSearchLinks, type CareLink } from "@/lib/care";
import type { CommerceLink } from "@/lib/commerce";
import { orderedShopLinks, shopLinkLabel } from "@/lib/shop-link";
import { inline, isSurvey, recommend, type RecoResult, type ScanReads, type Survey } from "@/lib/recommend";
import { recordFunnelEvent } from "@/lib/funnel";
import { createTapGuard } from "@/lib/tap-guard";
import { useFunnelPageView } from "@/app/use-funnel-page-view";
import { isScanReads, isSkinReads } from "@/lib/last-result";
import { resumeLastResult } from "@/lib/resume-last-result";
import { recordCareIntent } from "@/lib/store";
import type { SkinReads } from "@/lib/skin";
import { budgetBand, type Sku } from "@/lib/skus";
import { offeredBudget } from "@/lib/survey-start";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import { textureType } from "@/lib/texture-type";
import { PackName } from "@/app/components/pack-name";
import { ArrowIcon } from "@/app/components/brand";
import { CommerceDisclosure } from "@/app/components/commerce-disclosure";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { t, useLanguage } from "@/lib/i18n";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionGet, sessionSet } from "@/lib/session-store";
import { jumpTo } from "@/lib/page-nav";
import { webFontReady } from "@/lib/web-font";

// The sessionStorage read below has to happen after mount (reading it during
// render is an SSR hydration mismatch), but it must not happen after a PAINT: the
// `!viewLoaded` branch is one viewport tall, and a visitor who scrolled down and
// then changed the language gets the whole subtree remounted under
// LanguageProvider's `key={active}`, which resets `viewLoaded`. If the browser
// lays out that 800px document the maximum scroll is 0, so `scrollY` is clamped,
// and the content coming back does not restore it. A layout effect runs inside the
// same commit, so the state update that brings the content back is flushed before
// the browser ever lays the short document out. The server has no layout pass;
// fall back to useEffect there to avoid the SSR warning (same shape as
// lib/i18n.tsx).
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// MODULE scope, not a `useRef`: `LanguageProvider` renders its children under
// `key={active}` (`lib/i18n.tsx`), so a language change unmounts and remounts this
// whole page and resets every ref in it — the same remount that made every page-view
// event fire twice (see `recordPageView` in `lib/funnel.ts`). A guard that the
// remount can clear is not a guard.
const careTapGuard = createTapGuard();

/** How tall the first picture can be with the first shop button still above the tab bar. The
 *  words above that button run from three lines to nine with the answers and the language,
 *  so the picture takes what they leave. */
function firstPictureHeight(image: HTMLImageElement): number {
  const shop = image.closest("article")?.querySelector("button");
  if (!shop) return PICTURE.max;
  const words = shop.getBoundingClientRect().bottom + window.scrollY - image.offsetHeight;
  const bar = document.querySelector<HTMLElement>(".tabbar")?.offsetHeight ?? 0;
  return Math.max(PICTURE.min, Math.min(PICTURE.max, Math.floor(window.innerHeight - bar - 12 - words)));
}

const PICTURE = { min: 72, max: 220 };

type CareView = { survey: Survey; scan: ScanReads; reads: SkinReads | null; result: RecoResult };

function loadCareView(): CareView | null {
  if (typeof window === "undefined") return null;
  // Returning visitor in a fresh tab (no sessionStorage): fall back to the
  // saved result, mirroring /report, so report's care CTA doesn't dead-end.
  // Through the session, as /report does, so a scan taken in this tab wins
  // over the saved reading (`lib/resume-last-result.ts`).
  if (!resumeLastResult()) return null;
  const raw = sessionGet(DEVICE_DATA_KEY.survey);
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  // The catch above only covers the parse. A value that PARSES to the wrong shape used
  // to go straight into recommend(), which throws at survey.concerns / survey.avoid
  // inside this mount effect — app/error.tsx then takes the page, commerce links and
  // all. Falling through to null lands on the path this page already has for "no survey".
  if (!isSurvey(parsed)) return null;
  const survey: Survey = { ...parsed, budget: offeredBudget(parsed.budget) };
  let scan: ScanReads = null;
  let reads: SkinReads | null = null;
  try {
    const scanRaw = sessionGet(DEVICE_DATA_KEY.scan);
    // Same hole again, one key over, and the one that does not announce itself: a
    // wrong-shaped `scan` does not throw, it makes `shouldApplyScan` true (it is a
    // truthiness test plus two optional fields), so the picks are the survey-only picks
    // and every reason on them opens "카메라에서 확인한 피부 특징과 ...". Structural
    // check, then fall back to no-scan, which is the copy this page already has.
    if (scanRaw) {
      const parsedScan: unknown = JSON.parse(scanRaw);
      if (isScanReads(parsedScan)) scan = parsedScan;
    }
  } catch {}
  try {
    const readsRaw = sessionGet(DEVICE_DATA_KEY.reads);
    // The third read of the same store, and the only one that had no guard. It is
    // harmless TODAY only because `careSummary` ignores its `_reads` argument
    // (`lib/care.ts:70`) — so the moment anything on /care renders a read field, a
    // wrong-shaped value is the cycle-33 defect again, on the screen that carries the
    // commerce links. Guarded now rather than when that happens, with the same
    // structural check /report and /studio use.
    if (readsRaw) {
      const parsedReads: unknown = JSON.parse(readsRaw);
      if (isSkinReads(parsedReads)) reads = parsedReads;
    }
  } catch {}

  return { survey, scan, reads, result: recommend(survey, scan) };
}

/** One shop: the table entry that gives it its order and words, and the record of it that
 *  `openCareLink` keeps. */
type Shop = { shop: CommerceLink; link: CareLink };

function shopsFor(sku: Sku, placement: string): Shop[] {
  const links = productSearchLinks(sku, placement);
  return orderedShopLinks(sku).flatMap((shop) => {
    const link = links.find((candidate) => candidate.merchant === shop.merchant);
    return link ? [{ shop, link }] : [];
  });
}

/** Neighbouring shops of the same kind. The web search pays nobody and the marketplaces may
 *  one day pay ARU, so the two never share a disclosure sentence. */
function shopGroups(shops: Shop[]): Shop[][] {
  const groups: Shop[][] = [];
  for (const entry of shops) {
    const last = groups.at(-1);
    if (last && last[0].shop.kind === entry.shop.kind) last.push(entry);
    else groups.push([entry]);
  }
  return groups;
}

/** The report opens on the step it was left on; this link promises the products one. */
function openProductsStep() {
  try {
    sessionSet(DEVICE_DATA_KEY.reportStep, "1");
  } catch {}
}

export default function CarePage() {
  // The routine page recorded only commerce_clicked, so a session that reached it
  // and clicked nothing looked identical to one that never arrived — which is the
  // difference between "the page does not convert" and "nobody gets here".
  useFunnelPageView("care_viewed");
  const { lang } = useLanguage();
  const [view, setView] = useState<CareView | null>(null);
  const [viewLoaded, setViewLoaded] = useState(false);
  const [expandedMerchants, setExpandedMerchants] = useState<Record<string, boolean>>({});
  const firstPicture = useRef<HTMLImageElement>(null);
  const [pictureHeight, setPictureHeight] = useState(PICTURE.max);

  useIsomorphicLayoutEffect(() => {
    // sessionStorage is client-only; reading it during the first render caused
    // an SSR hydration mismatch (React #418), so load after mount instead. A
    // LAYOUT effect, not a passive one, so the empty `!viewLoaded` branch is never
    // laid out — see the note above the helper. The
    // `react-hooks/set-state-in-effect` disable the passive version needed is gone
    // with it: the rule does not fire on a layout effect, and leaving the directive
    // in made eslint report an unused one.
    setView(loadCareView());
    setViewLoaded(true);
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!firstPicture.current) return;
    const measure = () => {
      if (firstPicture.current) setPictureHeight(firstPictureHeight(firstPicture.current));
    };
    measure();
    // Once more when the web font has arrived, which can move a line.
    void webFontReady().then(measure);
    // Width only: a phone's address bar folding away changes the height mid-scroll, and the
    // picture must not grow under the reader's thumb.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      measure();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [viewLoaded]);

  const summary = careSummary(view?.survey ?? null, view?.reads ?? null, view?.result ?? null);
  const topPicks = view?.result.picks.slice(0, 3) ?? [];
  const clinics = clinicLinks(lang);

  function openCareLink(link: CareLink, context?: string) {
    // One double-tap used to run this whole body twice: measured before the guard,
    // a `dblclick` on the purchase button gave `window.open=2` and
    // `commerce_clicked=2`. The guard is a synchronous time window keyed by href
    // (`lib/tap-guard.ts`) and not an in-flight flag, because nothing here is in
    // flight — and nothing may be awaited before the open, for the reason the next
    // comment gives. A deliberate second tap after the window still opens and still
    // records.
    if (careTapGuard(link.href)) return;
    // Open synchronously inside the click gesture — awaiting the record first
    // pushes window.open past the user-gesture window and popup blockers kill it.
    void recordCareIntent({
      kind: link.kind,
      label: link.label,
      href: link.href,
      locale: lang,
      context,
      sku_id: link.skuId,
      merchant: link.merchant,
      placement: link.placement,
      region: link.region,
    });
    if (link.kind === "purchase") {
      recordFunnelEvent("commerce_clicked", { placement: link.placement ?? "care", merchant: link.merchant ?? "search" });
    }
    window.open(link.href, "_blank", "noopener,noreferrer");
  }

  if (!viewLoaded) return <main style={{ minHeight: "100svh" }} />;

  if (!view) {
    return (
      <main className="with-tabbar">
        <div className="page page-top">
          <h1 className="d2">{t("아직 고른 제품이 없어요")}</h1>
          <p className="body" style={{ marginTop: 8 }}>{t("질문 5개에 답하면 내 피부에 맞춘 제품과 파는 곳을 여기에서 볼 수 있어요.")}</p>
          <Link href="/survey" className="btn btn-ink" style={{ marginTop: 20 }}>{t("내 제형 찾기")}</Link>
          <div style={{ marginTop: 28, borderRadius: 14, overflow: "hidden", background: texBg("dew") }}>
            <TextureImage k="dew" eager style={{ width: "min(100%, 400px)", margin: "0 auto" }} />
          </div>
        </div>
      </main>
    );
  }

  const texture = TEXTURE_COPY[textureType(view.survey, view.scan).key];

  return (
    <main className="with-tabbar">
      <div className="page page-top">
        <h1 className="d2">{t("{name} 피부에 맞춘 제품", { name: t(texture.name) })}</h1>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 16 }}>
          <p className="small">{[t(view.survey.category), t("{type} 피부", { type: t(view.survey.type) })].join(" · ")}</p>
          {topPicks.length > 0 && <Link href="/report" className="link link-muted" onClick={openProductsStep}>{t("다른 종류 보기")}</Link>}
        </div>
        {/* Someone who named breakouts gets the consultation links one tap away, not only
            under the products. */}
        {summary.clinicPriority && <a href="#care-clinic" className="link link-muted" onClick={(event) => jumpTo(event, "care-clinic")}>{t("피부 고민이 계속 신경 쓰인다면")}</a>}

        {topPicks.length === 0 && (
          // A stored survey can name a category the catalogue no longer ships.
          <section style={{ marginTop: 20 }}>
            <p className="body">{t("이 종류에는 아직 보여드릴 제품이 없어요. 다른 종류를 골라 보세요.")}</p>
            <Link href="/survey" className="btn btn-ink" style={{ marginTop: 16 }}>{t("질문 다시 답하기")}</Link>
          </section>
        )}

        {topPicks.map((pick, index) => {
          const { sku } = pick;
          const links = shopsFor(sku, `care_${lang}`);
          const expanded = Boolean(expandedMerchants[sku.id]);
          const visibleLinks = expanded ? links : links.slice(0, 1);
          const merchantPanelId = `care-merchants-${sku.id}`;
          const nameId = `care-name-${sku.id}`;

          return (
            <article key={sku.id} data-testid="care-product" style={{ marginTop: index === 0 ? 16 : 52 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img ref={index === 0 ? firstPicture : undefined} src={sku.image} alt="" width={440} height={440} loading={index === 0 ? "eager" : "lazy"} style={{ ...productImage, height: index === 0 ? pictureHeight : 200 }} />
              <p className="small" style={{ marginTop: 14, fontWeight: 600 }}>{t(sku.brand)}</p>
              <h2 id={nameId} className="d3" style={{ marginTop: 1 }}>{t(sku.name)}</h2>
              <PackName sku={sku} />
              <p className="small" style={{ marginTop: 3 }}>
                {[sku.texture && t(sku.texture), sku.volume && t(sku.volume), t("정가 {price}", { price: inline(budgetBand(sku.price)) })].filter(Boolean).join(" · ")}
              </p>
              <p style={{ margin: "10px 0 0", fontSize: 15.5, lineHeight: 1.55, color: "var(--ink-soft)" }}>{t(pick.reason)}</p>
              {pick.watchOut && <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--alert)" }}>{t(pick.watchOut)}</p>}

              {/* The toggle is a SIBLING of the panel, not a child of it: inside, its own
                  aria-controls would name a region that contains it, and a screen reader
                  following that relationship lands back on the button it came from. */}
              <div id={merchantPanelId}>
                {shopGroups(visibleLinks).map((group, groupIndex) => (
                  <div key={group[0].shop.merchant} style={{ marginTop: groupIndex === 0 ? 10 : 18 }}>
                    <CommerceDisclosure merchant={group[0].shop.kind === "global" ? "global-search" : undefined} style={{ marginTop: 0, marginBottom: 8 }} />
                    {group.map(({ shop, link }, i) =>
                      // One shop per product is a button and the rest are rows, so the one
                      // tap that matters is the only dark thing on the first screen.
                      groupIndex === 0 && i === 0 ? (
                        <button
                          key={shop.merchant}
                          type="button"
                          className={index === 0 ? "btn btn-ink" : "btn btn-line"}
                          aria-describedby={nameId}
                          onClick={() => openCareLink(link, sku.id)}
                        >
                          {shopLinkLabel(shop)} <ArrowIcon size={20} />
                        </button>
                      ) : (
                        <LinkRow key={shop.merchant} label={shopLinkLabel(shop)} note={t(link.note)} describedBy={nameId} onClick={() => openCareLink(link, sku.id)} />
                      )
                    )}
                  </div>
                ))}
              </div>
              {links.length > 1 && (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={merchantPanelId}
                  aria-describedby={nameId}
                  onClick={() => setExpandedMerchants((current) => ({ ...current, [sku.id]: !expanded }))}
                  style={moreShops}
                >
                  {expanded ? t("다른 판매처 닫기") : t("다른 판매처 보기")}
                  <span aria-hidden>{expanded ? "↑" : "↓"}</span>
                </button>
              )}
            </article>
          );
        })}

        {topPicks.length > 0 && (
          <p className="tiny" style={{ marginTop: 28 }}>{t("제품 옆 이미지는 제형을 표현한 그림이에요. 실제 색과 포장은 판매처에서 확인해 주세요.")}</p>
        )}

        <section id="care-clinic" style={{ marginTop: 48, paddingTop: 28, borderTop: "1px solid var(--line)" }}>
          <h2 className="d3">{t("피부 고민이 계속 신경 쓰인다면")}</h2>
          {summary.clinicPriority && <p style={{ margin: "6px 0 0", fontSize: 15, fontWeight: 600, color: "var(--ink)" }}>{t("상담 우선 고려")}</p>}
          <p className="small" style={{ marginTop: 8 }}>
            {t("이 분석은 미용 참고용이에요. 통증·급격한 변화·지속되는 트러블이 있다면 앱보다 전문 진료를 먼저 받아보세요.")}
          </p>
          <div style={{ marginTop: 14 }}>
            {clinics.map((link) => (
              <LinkRow key={link.label} label={t(link.label)} note={t(link.note)} onClick={() => openCareLink(link, view.survey.type)} />
            ))}
          </div>
          <p className="small" style={{ marginTop: 14 }}>{t("상담 전에 지금 쓰는 제품 이름을 적어 두면 설명하기 쉬워요.")}</p>
          <p className="small" style={{ marginTop: 4 }}>{t("시술이나 처방 판단은 앱이 아니라 병원 상담에서 결정해야 해요.")}</p>
        </section>

        <Link href="/privacy" className="link link-muted" style={{ marginTop: 20 }}>{t("개인정보와 동의")}</Link>
      </div>
    </main>
  );
}

/** A quiet way out of the page: where it goes, a line about it, and an arrow. */
function LinkRow({ label, note, describedBy, onClick }: { label: string; note: string; describedBy?: string; onClick: () => void }) {
  return (
    <button type="button" aria-describedby={describedBy} onClick={onClick} style={linkRow}>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 15.5, fontWeight: 600, lineHeight: 1.4, color: "var(--ink)" }}>{label}</span>
        <small className="small" style={{ display: "block" }}>{note}</small>
      </span>
      <ArrowIcon size={20} />
    </button>
  );
}

const productImage: React.CSSProperties = { display: "block", width: "100%", borderRadius: 14, objectFit: "cover" };
const linkRow: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, width: "100%", minHeight: "var(--tap-min)", padding: "12px 0", background: "none", border: 0, borderBottom: "1px solid var(--line)", color: "var(--ink)", textAlign: "start", cursor: "pointer" };
const moreShops: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%", minHeight: "var(--tap-min)", marginTop: 6, padding: 0, background: "none", border: 0, color: "var(--ink-soft)", fontSize: 14.5, fontWeight: 600, textAlign: "start", cursor: "pointer" };
