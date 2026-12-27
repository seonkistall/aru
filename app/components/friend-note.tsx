"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { recordPageView } from "@/lib/funnel";
import { firstVisitLang, LANGS, savedLang, useLang, type Lang } from "@/lib/i18n";
import { rememberFriendType, typePath } from "@/lib/share-type";
import type { TextureKey } from "@/lib/texture-type";

/**
 * The line above the type's name. A visit from someone's share says whose skin it is and
 * keeps that type for this tab, so the visitor's own result can compare the two. A visit
 * from a search engine gets the plain line.
 *
 * It also offers the page in the visitor's own language when the address is in another
 * one: the link was written in the sender's.
 */
export function FriendNote({ typeKey, lang, fallback, friend }: { typeKey: TextureKey; lang: Lang; fallback: string; friend: string }) {
  const { saved, setLang } = useLang();
  const [fromFriend, setFromFriend] = useState(false);
  const [own, setOwn] = useState<Lang | null>(null);
  const recorded = useRef(false);

  useEffect(() => {
    const shared = new URLSearchParams(window.location.search).get("via") === "friend";
    // On a first visit the page's own language is the app's, so ask the browser instead.
    // Read directly: while the page hydrates, `saved` is still the server's English.
    const chosen = savedLang();
    const preferred = chosen !== lang ? chosen : firstVisitLang("/", window.navigator.languages ?? []);
    /* eslint-disable react-hooks/set-state-in-effect */
    setFromFriend(shared);
    setOwn(preferred !== lang ? preferred : null);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (!shared || recorded.current) return;
    recorded.current = true;
    rememberFriendType(typeKey);
    recordPageView("share_landed");
  }, [typeKey, lang, saved]);

  const other = LANGS.find((entry) => entry.code === own);
  return (
    <>
      {other && (
        <Link href={`${typePath(other.code, typeKey)}${fromFriend ? "?via=friend" : ""}`} lang={other.code === "zh" ? "zh-Hans" : other.code} onClick={() => setLang(other.code)} className="link" style={{ display: "flex", marginBottom: 6 }}>
          {other.label}
        </Link>
      )}
      <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--ink)" }}>{fromFriend ? friend : fallback}</p>
    </>
  );
}
