import { useRef, useState } from "react";
import { t } from "@/lib/i18n/core";
import { leaveOut, type Taken } from "@/lib/leave-out";

/** The way out for a phone two people use. Asked here and nowhere later: what is kept is
 *  numbers, so no list of past photos could tell anyone whose they were. */
export function SomeoneElse({ taken, onChange }: { taken: Taken; onChange: (leftOut: boolean) => void }) {
  const undo = useRef<(() => void) | null>(null);
  const [state, setState] = useState<"counted" | "out" | "back">("counted");
  const out = state === "out";
  return (
    <div style={{ marginTop: state === "counted" ? 4 : 28 }}>
      <p role="status" className="body" style={{ margin: 0 }}>
        {out ? t("이 사진은 비교와 촬영 기록, 내 결과에서 뺐어요.") : state === "back" ? t("이 사진을 다시 넣었어요.") : ""}
      </p>
      <button
        type="button"
        className="link link-muted"
        onClick={() => {
          if (undo.current) undo.current();
          undo.current = undo.current ? null : leaveOut(taken);
          setState(undo.current ? "out" : "back");
          onChange(undo.current !== null);
        }}
      >
        {out ? t("되돌리기") : t("다른 사람을 찍었어요")}
      </button>
    </div>
  );
}
