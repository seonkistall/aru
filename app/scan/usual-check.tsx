import { useState } from "react";
import { getLang, t } from "@/lib/i18n/core";
import { setAside } from "@/lib/leave-out";
import { getScanMemory, MEMORY_AXES, type Comparison, type MemoryAxis, type Verdict } from "@/lib/scan-memory";

const LABEL: Record<MemoryAxis, string> = { oil: "유분", redness: "붉은기", texture: "모공/결" };
const SAID: Record<Verdict, string> = {
  up: "평소보다 많이 보여요",
  down: "평소보다 적게 보여요",
  same: "평소와 비슷해요",
  unclear: "구분하기 어려워요",
};

const dates = (from: number, to: number) => new Intl.DateTimeFormat(getLang(), { month: "long", day: "numeric" }).formatRange(from, to);

/** Today's photo against this person's own earlier ones, or why it was not compared.
 *  `times` are the photos of this sitting, which the person can set aside. */
export function UsualCheck({ usual, times = [] }: { usual: Comparison; times?: number[] }) {
  const [undo, setUndo] = useState<(() => void) | null>(null);
  // Read back from the store, because this card leaves the screen while "다른 사람" is on.
  const [aside, setIsAside] = useState(() => times.length > 0 && !getScanMemory().some(({ ts }) => times.includes(ts)));
  const says = (...said: Verdict[]) => !aside && usual.state === "compared" && MEMORY_AXES.some((axis) => said.includes(usual.axes[axis].verdict));
  // One button for both ways, so the focus stays on it.
  const toggle = () => {
    undo?.();
    const back = aside ? null : setAside(times);
    setUndo(() => back);
    setIsAside(!aside);
  };
  return (
    <section data-testid="usual-check" style={{ marginTop: 28 }}>
      <h2 className="d3">{t("평소와 비교")}</h2>
      <p role="status" className="body" style={{ marginTop: 6 }}>
        {aside
          ? t("이 사진은 비교에서 뺐어요. 다음에 평소처럼 찍으면 다시 비교해요.")
          : usual.state === "first"
            ? t("오늘 찍은 사진이 기준이에요. 다른 날 비슷한 빛에서 찍으면 평소와 달라졌는지 알려드려요.")
            : usual.state === "light"
              ? t("지난 사진과 빛이나 거리, 안경이 달라 보여서 비교하지 않았어요. 같은 자리에서 비슷한 거리로 평소처럼 찍으면 비교할 수 있어요.")
              : t("{dates}에 비슷한 빛에서 찍은 사진과 비교했어요.", { dates: dates(usual.from, usual.to) })}
      </p>
      {!aside && usual.state === "compared" && (
        <dl style={{ margin: "12px 0 0", borderTop: "1px solid var(--line)" }}>
          {MEMORY_AXES.map((axis) => {
            const { verdict } = usual.axes[axis];
            return (
              <div key={axis} style={{ display: "flex", justifyContent: "space-between", gap: 14, padding: "11px 0", borderBottom: "1px solid var(--line)", fontSize: 15, lineHeight: 1.5 }}>
                <dt style={{ color: "var(--ink)" }}>{t(LABEL[axis])}</dt>
                <dd style={{ margin: 0, fontWeight: verdict === "unclear" ? 400 : 700, color: verdict === "unclear" ? "var(--text-muted)" : "var(--ink)", textAlign: "end" }}>{t(SAID[verdict])}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {/* On drawn faces, make-up worn on one of the days only was called a change in the skin for
          two in three, and glasses for one in ten (docs/scan-model.md). */}
      {says("up", "down") && <p className="small" style={{ marginTop: 10 }}>{t("화장이나 안경이 평소와 다르면 그 때문에 달라 보일 수 있어요.")}</p>}
      {/* A refused comparison has nothing to set aside: this photo is only ever held against its own light. */}
      {(aside ? undo !== null : times.length > 0 && usual.state !== "light") && (
        <button type="button" className="link link-muted" onClick={toggle}>
          {t(aside ? "되돌리기" : says("up", "down") ? "이 사진은 비교에서 빼기" : "화장이나 안경이 평소와 달라요")}
        </button>
      )}
      {says("unclear") && <p className="small" style={{ marginTop: 10 }}>{t("사진마다 생기는 차이보다 큰 변화만 말해요.")}</p>}
      <p className="small" style={{ marginTop: 10 }}>{t("시험 중인 ARU 자체 모델이 이 브라우저로 찍은 사진을 모두 한 사람으로 보고 비교해요. 비교에는 사진에서 읽은 숫자만 써요.")}</p>
    </section>
  );
}
