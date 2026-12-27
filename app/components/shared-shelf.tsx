import { sharedShelf } from "@/lib/share-type";
import { TEXTURE_COPY } from "@/lib/texture-copy";
import type { TextureKey } from "@/lib/texture-type";
import { t } from "@/lib/i18n/core";
import { CheckIcon } from "./brand";
import { TextureImage, texBg } from "./texture-image";

/** Two types side by side, and which everyday steps they could buy one of. */
export function SharedShelf({ mine, friend }: { mine: TextureKey; friend: TextureKey }) {
  const { shared, own } = sharedShelf(mine, friend);
  return (
    <section id="together" data-testid="shared-shelf" style={{ marginTop: 40, scrollMarginTop: 72 }}>
      <h2 className="d2">{t("6개 중 {n}개는 같이 써도 돼요", { n: shared.length })}</h2>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", marginTop: 18, borderRadius: 14, overflow: "hidden" }}>
        {([[mine, t("나")], [friend, t("친구")]] as const).map(([key, who], i) => (
          <div key={i} style={{ background: texBg(key), color: "var(--ink)", padding: "14px 14px 0", overflow: "hidden" }}>
            <p style={{ margin: 0, fontSize: 14 }}>{who}</p>
            <p style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.35 }}>{t(TEXTURE_COPY[key].name)}</p>
            <TextureImage k={key} small />
          </div>
        ))}
      </div>
      <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
        {[...shared, ...own].map((step) => {
          const together = shared.includes(step);
          return (
            <li key={step} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, minHeight: 46, borderBottom: "1px solid var(--line)", fontSize: 15.5 }}>
              <span style={{ fontWeight: 600 }}>{t(step)}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: together ? "var(--ink)" : "var(--text-muted)" }}>
                {together && <CheckIcon size={18} />}
                {together ? t("하나로 같이") : t("각자 따로")}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="small" style={{ marginTop: 10 }}>{t("윤기, 당김, 반응이 서로 다른 단계만 따로 골랐어요. 얼굴에 닿는 도구는 같이 쓰지 않는 게 좋아요.")}</p>
    </section>
  );
}
