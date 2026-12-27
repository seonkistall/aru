"use client";

import { useFunnelPageView } from "@/app/use-funnel-page-view";

/** Counts a visit to a landing page the server renders. */
export function HomeView() {
  useFunnelPageView("home_viewed");
  return null;
}
