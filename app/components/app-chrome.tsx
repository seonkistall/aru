"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { hasLastResult } from "@/lib/last-result";
import { t } from "@/lib/i18n/core";
import { REPORT_START_EVENT } from "@/lib/page-nav";
import { BottleIcon, CameraIcon, HomeIcon, LogIcon, TypeIcon, Wordmark } from "./brand";
import { LanguageSwitcher } from "./language-switcher";

/** Research consoles keep their own layout; they only need the language picker. */
const INTERNAL = ["/ops", "/pilot", "/eval"];
/** Screens someone comes back to. The quiz, the camera and the shared type pages are
 *  single tasks with their own way forward, so they carry no tab bar. */
const TABBED = ["/report", "/care", "/log", "/checkin"];

const under = (path: string, list: string[]) => list.some((base) => path === base || path.startsWith(`${base}/`));

export function AppHeader() {
  const path = usePathname() ?? "/";
  const router = useRouter();
  // A type page has its language in its address, so a pick in the menu moves there. The query
  // goes along: it says the visitor came from a friend's link.
  const typeKey = /^\/t\/[a-z]{2}\/([a-z]+)/.exec(path)?.[1];
  if (under(path, INTERNAL)) {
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
      <LanguageSwitcher onPick={typeKey ? (code) => router.push(`/t/${code}/${typeKey}${window.location.search}`) : undefined} />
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
