"use client";

import { useEffect, useState } from "react";
// Product row with stable catalogue facts and ingredient-fit context. Seed prices are
// shown only as broad bands; current sale information stays with the merchant. The image
// is a render of the product's texture, not a photo of the pack: ARU holds no licence to
// the retailers' pack shots.
import { useOnReturn } from "@/app/use-on-return";
import { commerceOutHref } from "@/lib/commerce";
import { firstShopLink, shopLinkLabel } from "@/lib/shop-link";
import { CommerceDisclosure } from "./commerce-disclosure";
import { recordFunnelEvent } from "@/lib/funnel";
import { createTapGuard } from "@/lib/tap-guard";
import { getProductUses, recordProductUse } from "@/lib/store";
import { inline, type Recommendation } from "@/lib/recommend";
import { budgetBand } from "@/lib/skus";
import { CheckIcon } from "./brand";
import { PackName } from "./pack-name";
import { t } from "@/lib/i18n/core";

// MODULE scope, shared by every card on the screen: a `useRef` inside the component
// is reset by `LanguageProvider`'s `key={active}` remount, and the keying by href
// already keeps one card from suppressing another.
const cardTapGuard = createTapGuard();

export function ProductCard({ pick, placement, first }: { pick: Recommendation; placement: string; first?: boolean }) {
  const { sku } = pick;
  const shop = firstShopLink(sku);
  const [useStatus, setUseStatus] = useState<"idle" | "started" | "saved" | "error">("idle");
  const started = useStatus === "started" || useStatus === "saved";

  useEffect(() => {
    // Pressing it again would move the start to today and take the before/after table and a
    // due check-in with it. Deleting the product on /log is the way to start it over.
    let live = true;
    void getProductUses()
      .then((uses) => {
        if (live && uses.some((use) => use.sku_id === sku.id)) setUseStatus((now) => (now === "idle" ? "started" : now));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sku.id]);
  // The start may have been recorded, or deleted, in another tab meanwhile.
  useOnReturn(() => {
    void getProductUses()
      .then((uses) => {
        const kept = uses.some((use) => use.sku_id === sku.id);
        setUseStatus((now) => (kept ? (now === "saved" ? now : "started") : now === "error" ? now : "idle"));
      })
      .catch(() => {});
  });

  // Three cards carry the same three controls, so each says which product it is for.
  const nameId = `product-name-${sku.id}`;

  async function confirmProductUse() {
    if (started) return;
    const saved = await recordProductUse({ sku_id: sku.id, name: sku.name });
    setUseStatus(saved ? "saved" : "error");
  }

  return (
    <article data-testid="product-card" style={{ padding: "20px 0 22px", borderTop: first ? undefined : "1px solid var(--line)", paddingTop: first ? 0 : 22 }}>
      <div style={{ display: "grid", gridTemplateColumns: "104px 1fr", gap: 16, alignItems: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sku.image} alt="" width={440} height={440} loading={first ? "eager" : "lazy"} style={{ width: 104, height: 104, borderRadius: 12, objectFit: "cover" }} />
        <div style={{ minWidth: 0 }}>
          <p className="small" style={{ fontWeight: 600 }}>{t(sku.brand)}</p>
          <h2 id={nameId} className="d3" style={{ marginTop: 2 }}>{t(sku.name)}</h2>
          <PackName sku={sku} />
          <p className="small" style={{ marginTop: 5 }}>
            {[sku.texture && t(sku.texture), sku.volume && t(sku.volume), t("정가 {price}", { price: inline(budgetBand(sku.price)) })].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      <p style={{ margin: "14px 0 0", fontSize: 15.5, lineHeight: 1.55, color: "var(--ink-soft)" }}>{pick.reason}</p>
      {pick.watchOut && <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--alert)" }}>{t(pick.watchOut)}</p>}

      <CommerceDisclosure merchant={shop.merchant} style={{ marginTop: 10 }} />
      <a
        href={commerceOutHref(sku.id, shop.merchant, placement)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          // One `dblclick` on a native `<a target="_blank">` opens 2 tabs, so the second
          // navigation is cancelled along with its duplicate event. The guard is keyed by
          // href, so the cards on a screen never block each other.
          if (cardTapGuard(event.currentTarget.href)) {
            event.preventDefault();
            return;
          }
          recordFunnelEvent("commerce_clicked", { placement, merchant: shop.merchant });
        }}
        aria-describedby={nameId}
        className="btn btn-ink btn-sm"
        style={{ marginTop: 8, minHeight: 50 }}
      >
        {shopLinkLabel(shop)}
      </a>

      <details style={{ marginTop: 6 }}>
        <summary aria-describedby={nameId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "var(--tap-min)", fontSize: 14.5, fontWeight: 600, color: "var(--ink-soft)" }}>
          {t("성분과 특징")}
          <span className="aru-details-marker" aria-hidden />
        </summary>
        <ul style={{ listStyle: "none", margin: "2px 0 8px", padding: 0, fontSize: 14.5, lineHeight: 1.5 }}>
          {pick.ingredientTags.map((tag) => (
            <li key={tag.name} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0" }}>
              <b style={{ fontWeight: 600 }}>{t(tag.name)}</b>
              <span style={{ color: "var(--text-muted)", textAlign: "end" }}>{tag.forConcern ? t("{concern} 고민", { concern: t(tag.forConcern) }) : t(tag.role)}</span>
            </li>
          ))}
        </ul>
        {sku.highlights.length > 0 && <p className="small">{sku.highlights.map((h) => t(h)).join(" · ")}</p>}
        <p className="small" style={{ marginTop: 6 }}>{t("현재 가격, 옵션, 전성분은 판매처에서 다시 확인해 주세요.")}</p>
      </details>

      <button type="button" onClick={confirmProductUse} aria-disabled={started} aria-describedby={nameId} className="btn btn-quiet btn-sm" style={{ marginTop: 4 }}>
        {started && <CheckIcon size={18} />}
        {started ? t("사용 시작일을 기록했어요.") : t("이 제품 사용 시작하기")}
      </button>
      {/* Always mounted, so a screen reader hears the outcome; a saved start is already on the button. */}
      <p role="status" className={useStatus === "error" ? undefined : "sr-only"} style={useStatus === "error" ? { margin: "8px 0 0", fontSize: 14, color: "var(--alert)" } : undefined}>
        {useStatus === "error" ? t("저장하지 못했어요. 브라우저 저장공간을 확인한 뒤 다시 시도해 주세요.") : useStatus === "saved" ? t("사용 시작일을 기록했어요.") : ""}
      </p>
    </article>
  );
}
