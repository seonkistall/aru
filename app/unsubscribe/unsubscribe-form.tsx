"use client";
import Link from "next/link";
import { useState } from "react";
import { t, useLanguage } from "@/lib/i18n";

/**
 * Why this screen distinguishes "this link is dead" from "we could not do it".
 *
 * `POST /api/reengage/unsubscribe` has four outcomes and only one of them means the
 * link is finished: 400 (the token does not verify), 503 (UNSUBSCRIBE_SECRET or the
 * Supabase admin client is not configured), 500 (the consent write failed), and a
 * request that never arrives at all, which `.catch(() => null)` turns into the same
 * `null` as a rejection. Until 2026-09-23 every one of them rendered
 * "이 링크는 사용할 수 없거나 유효 기간이 지났어요."
 *
 * That is the wrong thing to say to three of the four. A person told their unsubscribe
 * link has expired stops trying — and then keeps receiving the mail they asked to stop,
 * because what actually happened was ARU's own server being misconfigured or their
 * request not landing. Revoking consent is the one action in the product that must not
 * fail quietly, so a retryable failure now says so and points at the mail itself as the
 * fallback route.
 *
 * The missing-token case is also no longer an alert. `role="alert"` is a live region,
 * and content present in it on the FIRST render is not an announcement of anything —
 * it is the page's own explanation of why the button is disabled, so it is plain text
 * tied to the button with `aria-describedby`. The alert is kept for what genuinely
 * arrives later: the outcome of a request the person made.
 */
type State = "idle" | "sending" | "done" | "expired" | "unavailable";

const NO_TOKEN_NOTE_ID = "unsubscribe-no-token";

// Tokens this tab has already unsubscribed. Module scope, because a language switch
// remounts the whole subtree under `key={active}` (`lib/i18n.tsx`) and component state
// does not survive it: a Korean recipient who landed on the English page, unsubscribed
// and then switched to 한국어 to read the confirmation got the prompt and the button
// back as if nothing had happened. Kept until the tab reloads, so a visitor who opts
// back in from /report in the same tab and then presses Back to this URL sees the
// confirmation rather than the button; that path needs a re-subscribe first, and the
// lost confirmation hit everyone who switched language.
const unsubscribedTokens = new Set<string>();

export function UnsubscribeForm({ token }: { token: string }) {
  useLanguage();
  const [state, setState] = useState<State>(() => (token && unsubscribedTokens.has(token) ? "done" : "idle"));

  async function unsubscribe() {
    setState("sending");
    const response = await fetch("/api/reengage/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    if (response?.ok) {
      unsubscribedTokens.add(token);
      setState("done");
      return;
    }
    // 400 is the only status that means the link itself is finished — the route
    // returns it for a token that does not verify and for a malformed body. 500, 503
    // and a request that never arrived are ARU's problem, and trying again can fix them.
    setState(response?.status === 400 ? "expired" : "unavailable");
  }

  const busy = !token || state === "sending";

  return (
    <main className="page page-top">
      <h1 className="d2">{t("이메일 알림을 그만 받을까요?")}</h1>
      {state === "done" ? (
        <p role="status" className="body" style={{ marginTop: 10 }}>{t("이메일 알림을 해지했어요. 이제 2주·4주 알림을 보내지 않을게요.")}</p>
      ) : (
        <>
          <p className="body" style={{ marginTop: 10 }}>{t("2주·4주 루틴 확인 메일을 중단해요.")}</p>
          <button type="button" className="btn btn-ink" onClick={unsubscribe} disabled={busy} aria-describedby={!token ? NO_TOKEN_NOTE_ID : undefined} style={{ marginTop: 24 }}>
            {state === "sending" ? t("처리 중…") : t("이메일 알림 해지하기")}
          </button>
          {!token && <p id={NO_TOKEN_NOTE_ID} style={note}>{t("이 링크는 사용할 수 없거나 유효 기간이 지났어요.")}</p>}
          {token && state === "expired" && <p role="alert" style={note}>{t("이 링크는 사용할 수 없거나 유효 기간이 지났어요.")}</p>}
          {token && state === "unavailable" && (
            <p role="alert" style={note}>{t("지금은 해지를 처리하지 못했어요. 잠시 후 다시 시도해 주세요. 계속 안 되면 받은 메일에 회신해 주세요.")}</p>
          )}
        </>
      )}
      <nav aria-label={t("관련 링크")} style={{ display: "flex", flexWrap: "wrap", columnGap: 24, marginTop: 28 }}>
        <Link href="/" className="link link-muted" style={{ minWidth: "var(--tap-min)" }}>{t("홈으로")}</Link>
        <Link href="/privacy" className="link link-muted">{t("개인정보와 동의")}</Link>
      </nav>
    </main>
  );
}

const note: React.CSSProperties = { margin: "14px 0 0", fontSize: 15, lineHeight: 1.55, color: "var(--alert)" };
