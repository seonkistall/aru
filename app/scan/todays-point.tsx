import { ProductCard } from "@/app/components/product-card";
import { texBg } from "@/app/components/texture-image";
import { SPOT, type Spot } from "@/lib/face-map";
import { t } from "@/lib/i18n/core";
import { rolesFor } from "@/lib/ingredients";
import { pickForConcern, type Survey } from "@/lib/recommend";
import type { SkinReads } from "@/lib/skin";

/** The one place to start with today, and one product for it. */
export function TodaysPoint({ point, reads, survey }: { point: Spot; reads: SkinReads; survey: Survey | null }) {
  const { place, concern, first, role, texture } = SPOT[point];
  const pick = pickForConcern(concern, survey, role);
  // Not every skin type and avoided ingredient leaves a product with such an ingredient.
  const holds = !pick || rolesFor(pick.sku.ingredientKeys).includes(role);
  return (
    <section data-testid="todays-point" aria-labelledby="todays-point" style={{ marginTop: 22, padding: "18px 14px 14px", borderRadius: 16, background: texBg(texture) }}>
      <div style={{ padding: "0 4px" }}>
        <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.4, fontWeight: 600, color: "var(--ink)" }}>{t("오늘의 포인트")}</p>
        <h2 id="todays-point" className="d2" style={{ marginTop: 2 }}>{t(place)} · {t(reads[point].value)}</h2>
        {holds && <p style={{ margin: "6px 0 0", fontSize: 15.5, lineHeight: 1.5, color: "var(--ink)" }}>{t(first)}</p>}
      </div>
      {pick && (
        <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--paper)" }}>
          <ProductCard pick={pick} placement="scan_point" first compact />
          <p className="small" style={{ marginTop: 10 }}>
            {survey ? t("내 답변과 이 사진을 함께 보고 골랐어요.") : t("사진만 보고 고른 첫 후보예요. 질문에 답하면 피부 타입과 피하고 싶은 성분까지 보고 다시 골라요.")}
          </p>
          <p className="tiny" style={{ marginTop: 6 }}>{t("제품 옆 이미지는 제형을 표현한 그림이에요. 실제 색과 포장은 판매처에서 확인해 주세요.")}</p>
        </div>
      )}
    </section>
  );
}
