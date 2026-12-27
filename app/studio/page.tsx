"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CARD_SIZE, downloadCardImage, ShareCard, shareCardImage, type CardFormat } from "@/app/components/share-card";
import { ArrowIcon, ShareIcon } from "@/app/components/brand";
import { currentType } from "@/lib/current-type";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { recordFunnelEvent } from "@/lib/funnel";
import { getLang, t } from "@/lib/i18n/core";
import { sessionGet, sessionSet } from "@/lib/session-store";
import { typeShareUrl } from "@/lib/share-type";
import type { TextureKey } from "@/lib/texture-type";

const FORMATS: { id: CardFormat; label: string }[] = [
  { id: "story", label: "스토리 9:16" },
  { id: "post", label: "게시물 3:4" },
];

// The chosen format, in the session because a language switch remounts this page
// (key={active} in lib/i18n.tsx). An older build kept the edited card text under this key;
// that shape, like any other, is no choice.
function loadFormat(): CardFormat {
  try {
    const draft = JSON.parse(sessionGet(DEVICE_DATA_KEY.studioDraft) ?? "null") as { format?: unknown } | null;
    if (draft?.format === "post") return "post";
  } catch {}
  return "story";
}

export default function Studio() {
  const cardRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [type, setType] = useState<TextureKey | null>(null);
  const [format, setFormat] = useState<CardFormat>("story");
  const [room, setRoom] = useState({ width: 320, height: 460 });
  const [busy, setBusy] = useState(false);
  // The finished PNG, laid over the preview once a download was asked for. The browsers
  // inside KakaoTalk, LINE and Instagram can refuse a download without saying so, and a
  // long press saves this one.
  const [image, setImage] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // Storage is client-only; reading it during render would break hydration.
    /* eslint-disable react-hooks/set-state-in-effect */
    setType(currentType());
    setFormat(loadFormat());
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    // The preview takes what is left once the header, the chips, both buttons and the line
    // under them are on screen, so the card can be saved without scrolling.
    const measure = () =>
      setRoom({
        width: Math.min(document.documentElement.clientWidth - 40, 400),
        height: Math.max(300, Math.min(600, window.innerHeight - 356)),
      });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    // The finished image looks like the preview it covers, so this line is the only sign
    // that the press worked, and on a short screen it starts below the fold.
    if (note) noteRef.current?.scrollIntoView({ block: "nearest" });
  }, [note]);

  if (!loaded) return <main style={{ minHeight: "100svh" }} aria-busy />;

  if (!type) {
    return (
      <main className="page page-top">
        <h1 className="d2">{t("먼저 내 제형을 찾아 주세요")}</h1>
        <p className="body" style={{ marginTop: 10 }}>{t("질문 5개에 답하면 결과를 이미지로 저장할 수 있어요.")}</p>
        <Link href="/survey" className="btn btn-ink" style={{ marginTop: 24 }}>
          {t("내 제형 찾기")} <ArrowIcon size={20} />
        </Link>
      </main>
    );
  }

  const size = CARD_SIZE[format];
  const scale = Math.min(room.width / size.width, room.height / size.height);

  const choose = (next: CardFormat) => {
    if (busy) return;
    setFormat(next);
    setImage(null);
    setNote(null);
    sessionSet(DEVICE_DATA_KEY.studioDraft, JSON.stringify({ format: next }));
  };

  const offer = (png: string) => {
    setImage(png);
    setNote({ text: t("이미지를 만들었어요. 사진 앱에 없으면 위 이미지를 길게 눌러 저장해 주세요."), error: false });
  };

  // The buttons are aria-disabled while a picture is being made: `disabled` would drop the
  // focus of the one just pressed. The sizes wait too, or the finished picture of one size
  // is laid over the card of the other.
  async function download() {
    if (!cardRef.current || busy) return;
    setBusy(true);
    setNote(null);
    try {
      offer((await downloadCardImage(cardRef.current)).image);
    } catch {
      setNote({ text: t("이미지를 만들지 못했어요. 다시 시도해 주세요."), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function share(key: TextureKey) {
    if (!cardRef.current || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const shared = await shareCardImage(cardRef.current, {
        shareUrl: typeShareUrl(getLang(), key),
        onShare: (done) => recordFunnelEvent("share_clicked", { surface: "studio", mode: done }),
      });
      if (shared.mode === "download") offer(shared.image);
    } catch (error) {
      // Closing the share sheet is a decision, not a failure.
      if ((error as Error).name !== "AbortError") setNote({ text: t("공유하지 못했어요. 이미지로 저장한 다음 올려 주세요."), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page page-top">
      <h1 className="d2">{t("내 제형 카드")}</h1>
      <div role="group" aria-label={t("이미지 크기")} className="chip-row" style={{ marginTop: 14 }}>
        {FORMATS.map(({ id, label }) => (
          <button key={id} type="button" className="chip" aria-pressed={format === id} aria-disabled={busy} onClick={() => choose(id)}>
            {t(label)}
          </button>
        ))}
      </div>

      {/* The card is laid out at its own size and only drawn smaller. Centred both ways, so
          the overflow it is scaled out of is the same in a right-to-left page. */}
      <div style={{ width: size.width * scale, height: size.height * scale, margin: "16px auto", position: "relative", borderRadius: 14, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ flex: "none", transform: `scale(${scale})` }}>
          <ShareCard ref={cardRef} type={type} format={format} />
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {image && <img src={image} alt={t("내 제형 카드")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />}
      </div>

      <button type="button" className="btn btn-ink" aria-disabled={busy} onClick={() => void share(type)}>
        {busy ? t("이미지를 만드는 중이에요") : <><ShareIcon size={20} /> {t("이미지 공유하기")}</>}
      </button>
      <button type="button" className="btn btn-quiet" style={{ marginTop: 8 }} aria-disabled={busy} onClick={() => void download()}>
        {t("이미지로 저장하기")}
      </button>
      <p ref={noteRef} role="status" style={{ margin: "10px 0 0", scrollMarginBottom: 16, minHeight: 22, fontSize: 14, textAlign: "center", color: note?.error ? "var(--alert)" : "var(--ink)" }}>{note?.text}</p>
    </main>
  );
}
