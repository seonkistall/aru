import { AXES, AXIS_COPY, axisWord } from "@/lib/texture-copy";
import type { AxisScores } from "@/lib/texture-type";
import { t } from "@/lib/i18n/core";

/** Where someone sits between the two words of each axis. The number behind the dot is
 *  never written out: 63 on a skin app reads as a grade, and none of these is one. */
export function TypeAxes({ scores }: { scores: AxisScores }) {
  return (
    <dl data-testid="type-axes" style={{ margin: 0, display: "grid", gap: 18 }}>
      {AXES.map((axis) => {
        const high = scores[axis] > 50;
        return (
          <div key={axis}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 15 }}>
              <dt style={{ color: "var(--text-muted)" }}>{t(AXIS_COPY[axis].label)}</dt>
              <dd style={{ margin: 0, fontWeight: 700, color: "var(--ink)" }}>{t(axisWord(axis, scores))}</dd>
            </div>
            <div aria-hidden style={{ position: "relative", height: 6, borderRadius: 3, background: "var(--line)", margin: "10px 0 7px" }}>
              <span style={{ position: "absolute", top: -2, bottom: -2, insetInlineStart: "50%", width: 1.5, background: "var(--muted)" }} />
              <span style={{ position: "absolute", top: "50%", insetInlineStart: `${scores[axis]}%`, width: 18, height: 18, borderRadius: 9, background: "var(--ink)", marginTop: -9, marginInlineStart: -9 }} />
            </div>
            <div aria-hidden style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)" }}>
              <span style={{ color: high ? undefined : "var(--ink)" }}>{t(AXIS_COPY[axis].low)}</span>
              <span style={{ color: high ? "var(--ink)" : undefined }}>{t(AXIS_COPY[axis].high)}</span>
            </div>
          </div>
        );
      })}
    </dl>
  );
}
