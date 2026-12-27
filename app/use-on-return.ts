"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `read` when a tab, or an installed app, comes back to the screen. A page that says
 * what day or week it is, or shows what another tab may have saved since, goes stale without
 * it: nothing remounts a page that was only left open.
 */
export function useOnReturn(read: () => void): void {
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
    };
  }, []);
}
