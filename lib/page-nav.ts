import type { MouseEvent } from "react";

/** Sent when the bar's /report link is pressed on /report itself: the page goes to its first step. */
export const REPORT_START_EVENT = "aru:report-start";

/**
 * Follows a link to a section of the same page without adding a history entry. A plain
 * `href="#id"` adds one that carries no router state, and Next.js ignores a Back that lands
 * on it: the address changes and the old screen stays. Focus moves too, because a keyboard
 * would otherwise carry on from the link.
 */
export function jumpTo(event: MouseEvent, id: string): void {
  event.preventDefault();
  const section = document.getElementById(id);
  const heading = section?.querySelector("h2") ?? section;
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
  section?.scrollIntoView();
}
