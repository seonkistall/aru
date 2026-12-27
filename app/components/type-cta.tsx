"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEVICE_DATA_KEY } from "@/lib/device-data";
import { sessionRemove } from "@/lib/session-store";
import { ArrowIcon } from "./brand";

type Words = { label: string; note: string };

/**
 * The type page's one button. Almost everyone who opens a shared link has never taken the
 * test, so that is what the server renders. A friend's visitor is also told that the two
 * results get compared, which is their reason to take it. Someone who already has a result,
 * and got this link back from the friend they sent theirs to, goes straight to the
 * comparison: without it the person who started the exchange never sees how it ended.
 */
export function TypeCta({ quiz, compare }: { quiz: Words; compare: Words }) {
  const [fromFriend, setFromFriend] = useState(false);
  const [canCompare, setCanCompare] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("via") !== "friend") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFromFriend(true);
    try {
      // Presence only. Reading the result properly would pull the catalogue into a public
      // page's bundle, and /report sends an unreadable one to the test by itself.
      setCanCompare(localStorage.getItem(DEVICE_DATA_KEY.lastResult) !== null);
    } catch {
      // Storage refused: the test is the right offer.
    }
  }, []);

  const words = canCompare ? compare : quiz;
  return (
    <>
      <Link
        href={canCompare ? "/report#together" : "/survey"}
        data-primary-action={canCompare ? "compare" : "quiz"}
        className="btn btn-ink"
        onClick={() => canCompare && sessionRemove(DEVICE_DATA_KEY.reportStep)}
      >
        {words.label} <ArrowIcon size={20} />
      </Link>
      <p style={{ margin: "10px 0 0", fontSize: 14.5, textAlign: "center", color: "var(--ink)" }}>
        {fromFriend ? compare.note : quiz.note}
      </p>
    </>
  );
}
