import { useMemo } from "react";
import { CheckIcon } from "@/app/components/brand";
import { t } from "@/lib/i18n/core";
import { coverCropFractions } from "@/lib/scan-geometry";
import { SAMPLING_LANDMARKS } from "@/lib/skin";
import { OpenIcon } from "./icons";
import { frameNote, frameNoteText } from "./scan-styles";
import {
  CAPTURE_MODES,
  CAPTURE_PROFILES,
  FACE_CONTOUR,
  type CaptureMode,
  type GuideZones,
  type Landmark,
  type Quality,
  type ZoneRect,
} from "./types";

/** Staff only: which capture profile the gate uses. */
export function ScanModePicker({ mode, onChange }: { mode: CaptureMode; onChange: (mode: CaptureMode) => void }) {
  return (
    <div style={{ marginTop: 16 }}>
      <div className="chip-row">
        {CAPTURE_MODES.map((item) => (
          <button key={item} type="button" className="chip" aria-pressed={item === mode} onClick={() => onChange(item)}>
            {t(CAPTURE_PROFILES[item].label)}
          </button>
        ))}
      </div>
      <p className="small" style={{ marginTop: 8 }}>{t(CAPTURE_PROFILES[mode].hint)}</p>
    </div>
  );
}

// Lines over the video are white, and green once what they frame can be captured. They sit
// on someone's face, not on the page, so neither colour is a page token.
const WAITING = "rgb(255 255 255 / 0.92)";
const LOCKED = "rgb(126 226 164)";

/** Where the face goes. Everything outside the outline is dimmed. */
export function GuideOval({ ready = false }: { ready?: boolean }) {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: "8% 12% 17%",
        border: `${ready ? 3 : 2}px solid ${ready ? LOCKED : WAITING}`,
        borderRadius: "48% 48% 45% 45%",
        boxShadow: "0 0 0 999px rgb(20 23 26 / 0.3)",
        pointerEvents: "none",
      }}
    />
  );
}

export function CameraGuide({ quality, zones }: { quality: Quality; zones: GuideZones | null }) {
  const locked = quality.face && quality.centered && quality.distance && quality.brightness && quality.noGlare && quality.skinReady;
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <GuideOval ready={locked} />
      {zones ? (
        <>
          {zones.contour.map((point, index) => (
            <div
              key={index}
              style={{
                position: "absolute",
                left: `${point.x}%`,
                top: `${point.y}%`,
                width: 2,
                height: 2,
                marginLeft: -1,
                marginTop: -1,
                borderRadius: 999,
                background: "rgb(255 255 255 / 0.55)",
                transition: "left .3s ease-out, top .3s ease-out",
              }}
            />
          ))}
          <TrackedZone label={t("이마")} rect={zones.tzone} locked={locked} />
          <TrackedZone label={t("왼쪽 볼")} rect={zones.leftCheek} locked={locked} />
          <TrackedZone label={t("오른쪽 볼")} rect={zones.rightCheek} locked={locked} />
        </>
      ) : (
        <>
          <GuideZone label={t("이마")} style={{ top: "18%", left: "34%", width: "32%", height: "11%" }} />
          <GuideZone label={t("왼쪽 볼")} style={{ top: "45%", left: "19%", width: "25%", height: "13%" }} />
          <GuideZone label={t("오른쪽 볼")} style={{ top: "45%", right: "19%", width: "25%", height: "13%" }} />
        </>
      )}
      <div style={frameNote}>
        <p style={frameNoteText}>{t(quality.message)}</p>
      </div>
    </div>
  );
}

const zoneLabel: React.CSSProperties = {
  position: "absolute",
  left: "50%",
  whiteSpace: "nowrap",
  color: "#fff",
  fontSize: 12,
  fontWeight: 700,
  lineHeight: 1.2,
  textShadow: "0 0 5px rgb(20 23 26 / 0.75)",
};

function TrackedZone({ label, rect, locked }: { label: string; rect: ZoneRect; locked: boolean }) {
  // Corner brackets rather than a box drawn over the face; the fill appears once locked.
  const stroke = `1.8px solid ${locked ? LOCKED : WAITING}`;
  const corner = (style: React.CSSProperties): React.CSSProperties => ({ position: "absolute", width: 10, height: 10, ...style });
  return (
    <div
      style={{
        position: "absolute",
        left: `${rect.left}%`,
        top: `${rect.top}%`,
        width: `${rect.width}%`,
        height: `${rect.height}%`,
        background: locked ? "rgb(126 226 164 / 0.12)" : "transparent",
        borderRadius: 6,
        transition: "left .3s ease-out, top .3s ease-out, width .3s ease-out, height .3s ease-out, background .25s",
      }}
    >
      <span style={corner({ left: 0, top: 0, borderTop: stroke, borderLeft: stroke, borderTopLeftRadius: 6 })} />
      <span style={corner({ right: 0, top: 0, borderTop: stroke, borderRight: stroke, borderTopRightRadius: 6 })} />
      <span style={corner({ left: 0, bottom: 0, borderBottom: stroke, borderLeft: stroke, borderBottomLeftRadius: 6 })} />
      <span style={corner({ right: 0, bottom: 0, borderBottom: stroke, borderRight: stroke, borderBottomRightRadius: 6 })} />
      <span style={{ ...zoneLabel, top: -18, transform: "translateX(-50%)" }}>{locked ? `${label} ✓` : label}</span>
    </div>
  );
}

// Guide rects come from the REAL sampling landmarks (lib/skin.ts) so what the
// user aligns is exactly what gets measured. Landmarks are normalized to the
// VIDEO frame, but the overlay lives in the 3:4 container that object-fit:
// cover crops the stream into — so coords are remapped to the visible region
// first (coverCropFractions from lib/scan-geometry), then mirrored to match
// the CSS-mirrored preview.

type GuidePoint = { x: number; y: number };

const LEFT_CHEEK_LANDMARKS = SAMPLING_LANDMARKS.cheeks.slice(0, 7);
const RIGHT_CHEEK_LANDMARKS = SAMPLING_LANDMARKS.cheeks.slice(7);

type GuideBounds = { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };

function pointBounds(points: GuidePoint[]): GuideBounds | null {
  if (!points.length) return null;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function zoneFromPoints(points: GuidePoint[], face: GuideBounds, pad: { x: number; y: number; faceX: number; faceY: number }): ZoneRect | null {
  const bounds = pointBounds(points);
  if (!bounds) return null;
  const padX = Math.max(bounds.width * pad.x, face.width * pad.faceX);
  const padY = Math.max(bounds.height * pad.y, face.height * pad.faceY);
  const minX = Math.max(0, bounds.minX - padX);
  const maxX = Math.min(1, bounds.maxX + padX);
  const minY = Math.max(0, bounds.minY - padY);
  const maxY = Math.min(1, bounds.maxY + padY);
  const round = (value: number) => Math.round(value * 1000) / 10;
  return { left: round(1 - maxX), top: round(minY), width: round(maxX - minX), height: round(maxY - minY) };
}

export function computeGuideZones(landmarks: Landmark[], videoWidth: number, videoHeight: number): GuideZones | null {
  const { fx, fy } = coverCropFractions(videoWidth, videoHeight);
  const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
  const mapPoint = (lm: Landmark): GuidePoint => ({
    x: clamp01((lm.x - (1 - fx) / 2) / fx),
    y: clamp01((lm.y - (1 - fy) / 2) / fy),
  });
  const pointsFor = (indices: number[]) =>
    indices
      .map((index) => landmarks[index])
      .filter((lm): lm is Landmark => Boolean(lm))
      .map(mapPoint);

  const tzonePoints = pointsFor(SAMPLING_LANDMARKS.tzone);
  const leftCheekPoints = pointsFor(LEFT_CHEEK_LANDMARKS);
  const rightCheekPoints = pointsFor(RIGHT_CHEEK_LANDMARKS);
  const face = pointBounds([...tzonePoints, ...leftCheekPoints, ...rightCheekPoints]);
  if (!face) return null;

  const tzone = zoneFromPoints(tzonePoints, face, { x: 0.28, y: 0.32, faceX: 0.035, faceY: 0.025 });
  const zoneA = zoneFromPoints(leftCheekPoints, face, { x: 0.24, y: 0.34, faceX: 0.032, faceY: 0.03 });
  const zoneB = zoneFromPoints(rightCheekPoints, face, { x: 0.24, y: 0.34, faceX: 0.032, faceY: 0.03 });
  if (!tzone || !zoneA || !zoneB) return null;

  // Label cheeks by their on-screen (mirrored) position.
  const [leftCheek, rightCheek] = zoneA.left <= zoneB.left ? [zoneA, zoneB] : [zoneB, zoneA];
  const contour = pointsFor(FACE_CONTOUR).map((point) => ({
    x: Math.round((1 - point.x) * 1000) / 10,
    y: Math.round(point.y * 1000) / 10,
  }));

  return { tzone, leftCheek, rightCheek, contour };
}

/** Before a face is found: roughly where the three areas will be. */
function GuideZone({ label, style }: { label: string; style: React.CSSProperties }) {
  return (
    <div style={{ position: "absolute", border: "1.5px dashed rgb(255 255 255 / 0.7)", borderRadius: 10, ...style }}>
      <span style={{ ...zoneLabel, top: "50%", transform: "translate(-50%, -50%)" }}>{label}</span>
    </div>
  );
}

export function QualityPanel({ quality, requireSteady, zonesReady }: { quality: Quality; requireSteady: boolean; zonesReady: boolean }) {
  const checks = useMemo(() => {
    // Keep the camera checklist aligned with what the user needs to trust the scan.
    const base: Array<[string, boolean]> = [
      ["얼굴", quality.face],
      ["측정영역", zonesReady],
      ["거리", quality.distance],
      ["밝기", quality.brightness],
      ["반사 없음", quality.noGlare],
      ["피부 선명도", quality.skinReady],
    ];
    if (requireSteady) base.push(["흔들림 없음", quality.steady]);
    return base;
  }, [quality, requireSteady, zonesReady]);
  return (
    // auto-fit, never one column per check: six columns of a 360px phone are 47px each and
    // cut the labels in every language. The label may wrap; it must not clip. The width cap
    // stops a fourth column on a wide screen, which leaves the six checks as four and two.
    <ul data-quality-checklist style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", maxWidth: 400, gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: "5px 6px" }}>
      {checks.map(([label, ok]) => (
        <li key={label} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13, lineHeight: 1.35, color: ok ? "var(--ink)" : "var(--text-muted)", fontWeight: ok ? 600 : 400 }}>
          <span style={{ display: "inline-flex", color: ok ? "var(--success)" : undefined }}>{ok ? <CheckIcon size={15} /> : <OpenIcon size={15} />}</span>
          <span style={{ minWidth: 0 }}>{t(label)}</span>
        </li>
      ))}
    </ul>
  );
}
