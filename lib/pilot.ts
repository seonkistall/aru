import { DEVICE_DATA_KEY } from "./device-data";

export type PilotLighting = "window" | "ceiling" | "dim" | "backlight" | "direct";
export type PilotBrowser = "ios-safari" | "android-chrome" | "desktop" | "other";
export type PilotStatus = "planned" | "consented" | "scanned" | "labeled" | "excluded";

export type PilotNote = {
  id: string;
  participant: string;
  participantId?: string;
  sessionId?: string;
  round?: string;
  deviceId?: string;
  reviewerId?: string;
  status?: PilotStatus;
  browser: PilotBrowser;
  lighting: PilotLighting;
  makeup: "none" | "light" | "heavy";
  glasses: boolean;
  hairCover: boolean;
  scanCompleted: boolean;
  labelComplete?: boolean;
  secondReviewNeeded?: boolean;
  excludedReason?: string;
  consentAi: boolean;
  consentCrop: boolean;
  notes: string;
  ts: number;
};

export type PilotSession = {
  participantId: string;
  sessionId: string;
  round: string;
  deviceId: string;
  reviewerId: string;
  startedAt: number;
};

const KEY = DEVICE_DATA_KEY.pilotNotes;
const SESSION_KEY = DEVICE_DATA_KEY.pilotSession;
// Same shape and the same reason as the 200 in lib/consent.ts and the 500 in
// lib/labels.ts: a device-local research log must not grow without a bound. A note is a
// small flat object, so 500 of them is well under a browser's quota — the cap is here so
// the store cannot be the thing that fills, and exportPilotNotes() is the way out before
// it bites.
const MAX_PILOT_NOTES = 500;
// Our own pilot is exactly P001-P030, and a partner's study P101-P999. The old 0[0-9][1-9]
// left the tens digit unconstrained and also matched P031-P099, inflating the pilot
// participant count on ops typos.
const PARTICIPANT_RE = /^P(00[1-9]|0[12][0-9]|030|(?!100)[1-9]\d{2})$/;

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
}

export const PILOT_PARTICIPANT_IDS = Array.from({ length: 30 }, (_, index) => `P${String(index + 1).padStart(3, "0")}`);

export function normalizeParticipantId(value: string): string {
  const clean = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^\d{1,2}$/.test(clean)) return `P${clean.padStart(3, "0")}`;
  if (/^P\d{1,2}$/.test(clean)) return `P${clean.slice(1).padStart(3, "0")}`;
  return clean;
}

export function isPilotParticipantId(value: string): boolean {
  return PARTICIPANT_RE.test(normalizeParticipantId(value));
}

/** Somebody in a partner's study, and not in our own pilot. */
export function ofPartner(participantId: string | undefined): boolean {
  return participantId !== undefined && /^P[1-9]/.test(participantId);
}

export function createPilotSession(input: {
  participant: string;
  round?: string;
  deviceId?: string;
  reviewerId?: string;
  sessionId?: string;
}): PilotSession {
  const participantId = normalizeParticipantId(input.participant);
  return {
    participantId,
    sessionId: input.sessionId?.trim() || `${participantId}-${Date.now()}`,
    round: input.round?.trim() || "pilot-1",
    deviceId: input.deviceId?.trim() || "unknown-device",
    reviewerId: input.reviewerId?.trim() || "unassigned",
    startedAt: Date.now(),
  };
}

/**
 * The one store in this family that is NOT an array, so `Array.isArray` is the wrong
 * guard for it and a blanket "same fix everywhere" would have been wrong here.
 *
 * All three call sites read `session.participantId` / `session.sessionId` after a
 * truthiness check (`app/scan/page.tsx`, `app/scan/use-capture-analysis.ts`,
 * `app/pilot/page.tsx`), so `null`, `false` and `0` were already neutralised by the
 * callers and nothing crashed. What was NOT neutralised is a TRUTHY non-session: on a
 * stored `5`, `"abcdef"` or `{"a":1}` the truthiness check passes, `participantId` is
 * `undefined`, and every consent event captured in that session lands UNSCOPED. That is
 * a silent loss in the research stream — participant scope is what the participant-
 * grouped cross-validation needs — rather than a visible failure, which makes it the
 * harder one to notice. So the check is on the two fields the callers actually read,
 * not merely on "is an object".
 * `tests/commerce-store-shape.test.ts`.
 */
export function getCurrentPilotSession(): PilotSession | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const candidate = parsed as Partial<PilotSession>;
    if (typeof candidate.participantId !== "string" || typeof candidate.sessionId !== "string") return null;
    return parsed as PilotSession;
  } catch {
    return null;
  }
}

export function setCurrentPilotSession(session: PilotSession): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

export function clearCurrentPilotSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SESSION_KEY);
}

/**
 * `Array.isArray` at the read, same guard and same argument as `lib/funnel.ts` and the
 * cycle-30 stores. Measured on the unguarded code, a stored `null` / `5` / `{}` /
 * `"abcdef"` / `false` was handed straight back, so `pilotNoteCount()` threw at
 * `.length` on `null` and `savePilotNote` threw at `all.push` on all five — inside
 * `/pilot`'s click handler, which is the screen an operator uses to establish
 * participant scope. Guarding at the read is also what lets the next save repair the
 * key. `tests/commerce-store-shape.test.ts`.
 */
export function getPilotNotes(): PilotNote[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? (parsed as PilotNote[]) : [];
  } catch {
    return [];
  }
}

export function pilotNoteCount(): number {
  return getPilotNotes().length;
}

export function summarizePilotNotes() {
  const rows = getPilotNotes();
  const byBrowser = countBy(rows, (row) => row.browser);
  const byLighting = countBy(rows, (row) => row.lighting);
  const byStatus = countBy(rows, (row) => row.status || "planned");
  const participantIds = new Set(rows.map((row) => row.participantId || normalizeParticipantId(row.participant)).filter(isPilotParticipantId));

  return {
    total: rows.length,
    participants: participantIds.size,
    completed: rows.filter((row) => row.scanCompleted).length,
    labelComplete: rows.filter((row) => row.labelComplete).length,
    secondReviewNeeded: rows.filter((row) => row.secondReviewNeeded).length,
    excluded: rows.filter((row) => row.status === "excluded" || Boolean(row.excludedReason)).length,
    aiConsent: rows.filter((row) => row.consentAi).length,
    cropConsent: rows.filter((row) => row.consentCrop).length,
    blockedByMakeupOrObstruction: rows.filter((row) => row.makeup === "heavy" || row.glasses || row.hairCover).length,
    byBrowser,
    byLighting,
    byStatus,
  };
}

/**
 * Append a pilot note and establish the participant scope. Returns the stored note, or
 * null when the device store refused it (quota, blocked site data, SSR) — the same
 * signal shape as recordConsentEvent and saveCropSample, so the caller can tell the
 * operator rather than silently dropping a roster row.
 */
export function savePilotNote(note: Omit<PilotNote, "id" | "ts">): PilotNote | null {
  if (typeof window === "undefined") return null;
  const session = createPilotSession({
    participant: note.participant,
    round: note.round,
    deviceId: note.deviceId,
    reviewerId: note.reviewerId,
    sessionId: note.sessionId,
  });
  const rec: PilotNote = { ...note, id: uid(), ts: Date.now() };
  rec.participantId = note.participantId || session.participantId;
  rec.sessionId = note.sessionId || session.sessionId;
  rec.round = note.round || session.round;
  rec.deviceId = note.deviceId || session.deviceId;
  rec.reviewerId = note.reviewerId || session.reviewerId;
  rec.status = note.status || (note.scanCompleted ? "scanned" : note.consentAi || note.consentCrop ? "consented" : "planned");
  // The participant scope is written BEFORE the note, and that order is the point of
  // this function rather than an accident of it. /scan reads getCurrentPilotSession()
  // on every consent toggle and passes participantId/sessionId into recordConsentEvent,
  // so an unestablished scope means every consent event for this participant lands
  // unscoped — and participant scope is what the participant-grouped cross-validation
  // needs. The scope is one small object under its own key; the note goes into the array
  // that grows. Writing the small one first means a full store costs the note, not the
  // scope. Both writes are guarded: this ran from /pilot's click handler with no
  // try/catch at all, so a QuotaExceededError escaped into React and setCurrentPilotSession
  // never ran.
  setCurrentPilotSession({
    participantId: rec.participantId,
    sessionId: rec.sessionId,
    round: rec.round,
    deviceId: rec.deviceId,
    reviewerId: rec.reviewerId,
    startedAt: rec.ts,
  });
  const all = getPilotNotes();
  all.push(rec);
  try {
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX_PILOT_NOTES)));
    return rec;
  } catch {
    return null;
  }
}

export function exportPilotNotes() {
  const rows = getPilotNotes();
  const header = [
    "id",
    "participant",
    "participantId",
    "sessionId",
    "round",
    "deviceId",
    "reviewerId",
    "status",
    "browser",
    "lighting",
    "makeup",
    "glasses",
    "hairCover",
    "scanCompleted",
    "labelComplete",
    "secondReviewNeeded",
    "excludedReason",
    "consentAi",
    "consentCrop",
    "notes",
    "ts",
  ];
  // A cell starting with = (and, in Excel and Google Sheets, + - @ or a tab / CR) opens as
  // a formula: in LibreOffice a note like "=> 재촬영 필요" showed Err:510 and was saved
  // back as Err:510. The leading apostrophe keeps it text; some spreadsheets, LibreOffice
  // among them, show the apostrophe. The pipeline reads only enum and boolean columns,
  // which never start with these.
  const esc = (value: unknown) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [header.join(","), ...rows.map((row) => header.map((key) => esc(row[key as keyof PilotNote])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `gyeol-pilot-notes-${rows.length}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function clearPilotNotes() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY);
}

function countBy<T extends string>(rows: PilotNote[], getKey: (row: PilotNote) => T): Partial<Record<T, number>> {
  return rows.reduce(
    (acc, row) => {
      const key = getKey(row);
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    },
    {} as Partial<Record<T, number>>
  );
}
