"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * A screen reached by a link or the tab bar opens at its top.
 *
 * Next.js measures the new page once, in the commit that shows it. The screens that read
 * device storage are one empty viewport tall at that moment, so their top counts as visible,
 * the scroll is left where the last page had it, and the content then comes in under it:
 * /care opened 1,400px down, below its first shop button. Back and Forward keep the place
 * the browser restores, and an address with a #target keeps that.
 *
 * Mounted beside `LanguageProvider`, not inside it: a language change remounts everything
 * under that provider and has to leave the scroll alone.
 */
export function OpenAtTop() {
  const path = usePathname();
  const shown = useRef(path);
  const popped = useRef<string | null>(null);

  useEffect(() => {
    const onPop = () => {
      popped.current = window.location.pathname;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    const back = popped.current === path;
    popped.current = null;
    if (!back && !window.location.hash) window.scrollTo(0, 0);
  }, [path]);

  return null;
}
