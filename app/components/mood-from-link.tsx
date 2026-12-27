"use client";

// Links shared before the type pages existed carry a mood in the hash (#m=NNN). They are
// still out there in chats, so the landing page keeps reading them. The hash is never sent
// to the server. New shares point at /t/{lang}/{type} instead (lib/share-type.ts).
import { useEffect, useRef, useState } from "react";
import { moodSummary, readMoodFromHash, type MoodLevels } from "@/lib/share-link";
import { recordPageView } from "@/lib/funnel";
import { t } from "@/lib/i18n/core";

export function MoodFromLink() {
  const [mood, setMood] = useState<MoodLevels | null>(null);
  // StrictMode double-invokes effects in dev, and LanguageProvider remounts this subtree
  // for every language but `en`, which recreates the ref; recordPageView covers that one.
  const landingRecorded = useRef(false);

  useEffect(() => {
    const arrived = readMoodFromHash(window.location.hash);
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setMood(arrived);
    if (arrived && !landingRecorded.current) {
      landingRecorded.current = true;
      recordPageView("share_landed");
    }
  }, []);

  if (!mood) return null;

  return (
    <div data-testid="shared-mood" style={{ marginTop: 28, padding: "16px 18px", borderRadius: 12, background: "var(--surface-tint)" }}>
      <p className="small">{t("친구가 피부 무드를 공유했어요")}</p>
      <p className="d3" style={{ marginTop: 4 }}>{t(moodSummary(mood))}</p>
    </div>
  );
}
