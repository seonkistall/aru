import type { CSSProperties } from "react";

// Inline styles the scan screen shares between its files. Buttons, links and type come
// from the classes in app/globals.css.

// The live screen has to hold the camera, the status line, the checklist and the capture
// button in one viewport, so the frame gives up width on a short one. 260px is what the
// header and everything under the frame add up to. The frame stays 3:4 whatever its width:
// computeGuideZones (guide.tsx) maps the face onto a 3:4 crop of the video.
export const liveColumn: CSSProperties = {
  width: "min(100%, max(240px, calc((100svh - 260px) * 0.75)))",
  marginInline: "auto",
};

/** `live` is false on the screens with no picture: the frame is hidden, not unmounted,
 *  because the hooks hold a ref to the <video> inside it. */
export function cameraFrame(live: boolean): CSSProperties {
  return {
    ...liveColumn,
    display: live ? "block" : "none",
    position: "relative",
    flexShrink: 0,
    aspectRatio: "3 / 4",
    marginTop: 4,
    borderRadius: 14,
    overflow: "hidden",
    background: "var(--surface-tint)",
  };
}

export const videoStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  transform: "scaleX(-1)",
  display: "block",
};

/** One line of text at the foot of the camera picture. */
export const frameNote: CSSProperties = {
  position: "absolute",
  insetInline: 12,
  bottom: 12,
  display: "flex",
  justifyContent: "center",
  pointerEvents: "none",
};

export const frameNoteText: CSSProperties = {
  margin: 0,
  background: "var(--paper)",
  color: "var(--ink)",
  borderRadius: 8,
  padding: "8px 13px",
  fontSize: 14.5,
  fontWeight: 600,
  lineHeight: 1.4,
  textAlign: "center",
  textWrap: "balance",
};

export const debugStyle: CSSProperties = {
  fontSize: 12,
  color: "var(--ink-soft)",
  background: "var(--surface-tint)",
  borderRadius: 8,
  padding: 12,
  marginTop: 8,
  overflowX: "auto",
};
