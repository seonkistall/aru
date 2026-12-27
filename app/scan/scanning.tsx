import { CheckIcon } from "@/app/components/brand";
import { t } from "@/lib/i18n/core";
import { OpenIcon } from "./icons";
import { ANALYSIS_STEPS } from "./types";

/** Over the held picture while it is read: one line sweeping down it. */
export function ScanSweep() {
  return (
    <div aria-hidden style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none", background: "rgb(20 23 26 / 0.28)" }}>
      <div style={{ position: "absolute", insetInline: 0, height: 2, background: "var(--paper)", animation: "gyeol-scan 1.8s ease-in-out infinite" }} />
    </div>
  );
}

/** The four stages of the analysis, each on screen for at least 0.3 s. `step` is the current one, 0-based. */
export function Scanning({ step }: { step: number }) {
  return (
    <div style={{ marginTop: 14 }}>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>{t("피부 신호를 읽는 중")}</p>
      <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
        {ANALYSIS_STEPS.map((label, index) => {
          const done = index < step;
          return (
            <li
              key={label}
              style={{ display: "flex", alignItems: "center", gap: 7, padding: "2px 0", fontSize: 14, lineHeight: 1.45, color: done || index === step ? "var(--ink)" : "var(--text-muted)", fontWeight: index === step ? 600 : 400 }}
            >
              <span style={{ display: "inline-flex", color: done ? "var(--success)" : undefined }}>{done ? <CheckIcon size={16} /> : <OpenIcon size={16} />}</span>
              <span>{t(label)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
