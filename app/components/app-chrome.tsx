"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearTabData, DEVICE_DATA_KEY } from "@/lib/device-data";
import { reloadUnseen } from "@/lib/funnel";
import { hasLastResult } from "@/lib/last-result";
import { t } from "@/lib/i18n/core";
import { REPORT_START_EVENT } from "@/lib/page-nav";
import { pageIsStale, tabIsCurrent } from "@/lib/session-store";
import { useOnReturn } from "@/app/use-on-return";
import { BottleIcon, CameraIcon, HomeIcon, LogIcon, TypeIcon, Wordmark } from "./brand";
import { LanguageSwitcher } from "./language-switcher";

/** Research consoles keep their own layout; they only need the language picker. */
const INTERNAL = ["/ops", "/pilot", "/eval"];
/** Screens someone comes back to. The quiz, the camera and the shared type pages are
 *  single tasks with their own way forward, so they carry no tab bar. */
const TABBED = ["/report", "/care", "/log", "/checkin"];

const under = (path: string, list: string[]) => list.some((base) => path === base || path.startsWith(`${base}/`));

/**
 * "Delete everything" in another tab. This one still holds the result, on screen and in its
 * session. What it stores goes at once, unless it was kept since the deletion; the screen
 * is loaded again when someone looks at it, because a page view recorded behind their back
 * would put a visitor id on the device they had just cleared. A window already in view loads
 * again at once, and that is not a view either.
 */
let cleared = false;
function startOver(reload: () => void): void {
  if (!tabIsCurrent()) clearTabData();
  cleared = true;
  if (document.visibilityState === "visible") reload();
}

export function AppHeader() {
  const path = usePathname() ?? "/";
  const router = useRouter();
  // A type page has its language in its address, so a pick in the menu moves there. The query
  // goes along: it says the visitor came from a friend's link.
  const typeTail = /^\/t\/[a-z]{2}(\/[a-z]+)?$/.exec(path);
  const internal = under(path, INTERNAL);

  useEffect(() => {
    if (internal) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || (event.key === DEVICE_DATA_KEY.deviceStart && event.newValue === null)) startOver(reloadUnseen);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [internal]);
  // A page the browser had put aside hears no storage event.
  useOnReturn(() => {
    if (!internal && (cleared || pageIsStale())) startOver(() => window.location.reload());
  });

  if (internal) {
    return (
      <div style={{ position: "fixed", top: 6, insetInlineEnd: 6, zIndex: 90, background: "var(--paper)", borderRadius: 8 }}>
        <LanguageSwitcher />
      </div>
    );
  }
  return (
    <header className="app-header">
      <Link href="/" className="wordmark" aria-label={t("아루 홈")}>
        <Wordmark />
      </Link>
      <LanguageSwitcher onPick={typeTail ? (code) => router.push(`/t/${code}${typeTail[1] ?? ""}${window.location.search}`) : undefined} />
    </header>
  );
}

export function TabBar() {
  const path = usePathname() ?? "/";
  // On the landing page the bar appears once there is something to come back to. Read
  // after mount: the server has no device storage, so a render-time read would not hydrate.
  const [returning, setReturning] = useState(false);
  useEffect(() => {
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setReturning(hasLastResult());
  }, [path]);
  // The landing page looks again when it comes back to the screen, and so does its bar.
  useOnReturn(() => setReturning(hasLastResult()));

  if (!under(path, TABBED) && !(path === "/" && returning)) return null;

  const tabs = [
    { href: "/", label: t("홈"), icon: <HomeIcon /> },
    { href: "/report", label: t("내 제형"), icon: <TypeIcon /> },
    { href: "/scan", label: t("촬영"), icon: <CameraIcon /> },
    { href: "/log", label: t("기록"), icon: <LogIcon /> },
    { href: "/care", label: t("제품"), icon: <BottleIcon /> },
  ];
  return (
    <nav className="tabbar" aria-label={t("주요 화면")}>
      <ul>
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              onClick={(event) => {
                // Already there, the link would change nothing on the later steps.
                if (tab.href !== "/report" || path !== "/report") return;
                event.preventDefault();
                window.dispatchEvent(new Event(REPORT_START_EVENT));
              }}
              aria-current={path === tab.href || (tab.href === "/log" && path === "/checkin") ? "page" : undefined}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
