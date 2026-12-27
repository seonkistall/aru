"use client";

import { useState } from "react";
import { getLang, t } from "@/lib/i18n/core";
import { getCurrentPilotSession } from "@/lib/pilot";

// Opt-in for the 2/4-week routine reminder (the daily-routine re-entry hook).
// Explicit consent, minimal PII, no dark patterns. Sending is owner-gated
// server-side; this only records the opt-in.

// Who has already opted in from this tab. Module scope, because /report renders this
// box only on its routine step and a language switch remounts the whole subtree, and
// either one threw the confirmation away: 이전 then 다음 brought back an empty form as if
// nothing had been sent. Keyed by the pilot participant and session ("" for a consumer)
// so the next participant on a shared pilot device still gets the form. Nothing about
// the address is kept, and a reload clears it, the same rule as /unsubscribe's form.
const optedInScopes = new Set<string>();

function optInScope(): string {
  const session = getCurrentPilotSession();
  return session ? `${session.participantId}/${session.sessionId}` : "";
}

export function ReengageOptIn() {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">(() => (optedInScopes.has(optInScope()) ? "done" : "idle"));

  async function submit() {
    if (!consent || !email.trim()) return;
    setState("sending");
    try {
      const res = await fetch("/api/reengage/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // No `context`: the opt-in sends no survey answer. The checkbox asks only to store
        // the email, and nothing reads reengage_contacts.context.
        body: JSON.stringify({ email: email.trim(), consent: true, locale: getLang() }),
      });
      if (res.ok) optedInScopes.add(optInScope());
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <div style={box}>
        <p role="status" style={{ fontSize: 15, color: "var(--success)", margin: 0 }}>{t("알림을 신청했어요. 2주 뒤에 잊지 않도록 알려드릴게요.")}</p>
      </div>
    );
  }

  return (
    <div style={box}>
      <h2 className="d3">{t("2주 뒤, 루틴은 잘 맞는지 같이 확인해 볼까요?")}</h2>
      <p className="body" style={{ marginTop: 8 }}>
        {t("2주와 4주 뒤에 한 번씩 이메일로 가볍게 알려드릴게요. 원할 때 언제든 그만 받을 수 있어요.")}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="stack"
        style={{ marginTop: 14, gap: 8 }}
      >
        <input
          type="email"
          required
          // The route's EMAIL_RE (lib/server/reengage-input.ts), unanchored as `pattern`
          // requires: type=email alone accepts "kim@gmail", which the route refuses, and
          // the visitor was told to try again later for an address that never passes.
          pattern="[^\s@]+@[^\s@]+\.[^\s@]+"
          inputMode="email"
          autoComplete="email"
          aria-label={t("이메일 주소")}
          placeholder={t("이메일 주소")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="field"
        />
        <label style={{ display: "flex", alignItems: "center", minHeight: "var(--tap-min)", gap: 10, fontSize: 14.5, color: "var(--ink-soft)", cursor: "pointer" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ accentColor: "var(--ink)", width: 20, height: 20, flexShrink: 0 }} />
          <span>{t("리마인드 발송을 위해 이메일 저장에 동의해요")}</span>
        </label>
        <button type="submit" disabled={!consent || !email.trim() || state === "sending"} className="btn btn-ink btn-sm">
          {state === "sending" ? "…" : t("이메일로 알림 받기")}
        </button>
      </form>
      {state === "error" && <p role="alert" style={{ fontSize: 14, color: "var(--alert)", margin: "8px 0 0" }}>{t("지금은 신청이 어려워요. 잠시 후 다시 시도해 주세요.")}</p>}
    </div>
  );
}

const box: React.CSSProperties = { marginTop: 40, paddingTop: 28, borderTop: "1px solid var(--line)" };
