import { clearHalfLog } from "@/lib/half-log";
import { clearSessionFallback, DEVICE_START_KEY, sessionRemove, TAB_START_KEY } from "@/lib/session-store";

export const DEVICE_DATA_KEY = {
  language: "aru.lang",
  // The language of the shared type page this tab arrived on. Session-scoped: it is not a pick.
  tabLanguage: "aru_tab_lang_v1",
  lastResult: "aru_last_result",
  scanHistory: "aru_scan_history_v1",
  // The scan model's numbers for each usable photo, for comparing with the next one. No photo.
  scanMemory: "aru_scan_memory_v1",
  consentEvents: "gyeol_consent_events_v1",
  cropSamples: "gyeol_crop_samples_v1",
  funnelEvents: "aru_funnel_events_v1",
  funnelVisitor: "aru_funnel_visitor_v1",
  funnelSession: "aru_funnel_session_v1",
  // Ids already acknowledged by a server, so a flush does not re-send them.
  // Listed below like every other key: "delete my device data" must clear the
  // cursor too, or a wiped device would go on suppressing its own events.
  funnelFlushed: "aru_funnel_flushed_v1",
  labels: "gyeol_labels_v1",
  pilotNotes: "gyeol_pilot_notes_v1",
  pilotSession: "gyeol_current_pilot_session_v1",
  purchases: "gyeol_purchases",
  checkins: "gyeol_checkins",
  careIntents: "gyeol_care_intents",
  scan: "gyeol_scan",
  reads: "gyeol_reads",
  survey: "gyeol_survey",
  // Which of /report's three steps the visitor is on. Session-scoped and
  // registered here for the same reason as the funnel cursor: "delete my
  // device data" has to clear everything ARU puts in a browser, including a
  // view position.
  reportStep: "aru_report_step_v1",
  // The answers on /survey before the visitor has submitted them. Session-scoped
  // and registered here for the same reason as the report step: "delete my device
  // data" has to clear everything ARU puts in a browser, a half-filled form
  // included.
  surveyDraft: "aru_survey_draft_v1",
  // The answers on a /checkin card before 기록하기 has been pressed, keyed by the
  // recorded product use. Session-scoped and registered here for the same reason as
  // the survey draft: "delete my device data" has to clear everything ARU puts in a
  // browser, a half-answered check-in included.
  checkinDraft: "aru_checkin_draft_v1",
  // The image size picked on /studio. Session-scoped, because a language switch remounts
  // the page, and registered here because "delete my device data" has to clear everything
  // ARU puts in a browser.
  studioDraft: "aru_studio_draft_v1",
  // When this device, and this tab, began to hold anything (lib/session-store.ts).
  deviceStart: DEVICE_START_KEY,
  tabStart: TAB_START_KEY,
  // One row a week from /log: how shine, tightness and reactivity compared with usual.
  skinLog: "aru_skin_log_v1",
  // Products the visitor typed in on /log themselves (name and start date).
  shelf: "aru_shelf_v1",
  // The texture type on the shared page this tab arrived from, so the result can say
  // which steps the two of them could share. One of eight keys; nothing about the friend.
  friendType: "aru_friend_type_v1",
  // Set as a window loads itself again after a deletion in another one, and taken back by the
  // page that comes up (lib/funnel.ts).
  reloaded: "aru_reloaded_v1",
} as const;

/**
 * "off" while the visitor has switched usage records off on /privacy; absent otherwise. Kept
 * apart from the list below on purpose: "delete all" would switch sending back on without a
 * word, so /privacy says next to the switch, and before the deletion, that this one stays.
 */
export const USAGE_SENDING_KEY = "aru_usage_sending_v1";

type DeviceDataArea = "local" | "session";
type DeviceDataGroup = "preferences" | "scan" | "survey" | "research" | "activity" | "analytics";
type DeviceDataEntry = { key: (typeof DEVICE_DATA_KEY)[keyof typeof DEVICE_DATA_KEY]; area: DeviceDataArea; group: DeviceDataGroup };

export const DEVICE_DATA_KEYS = [
  { key: DEVICE_DATA_KEY.language, area: "local", group: "preferences" },
  { key: DEVICE_DATA_KEY.tabLanguage, area: "session", group: "survey" },
  { key: DEVICE_DATA_KEY.lastResult, area: "local", group: "scan" },
  { key: DEVICE_DATA_KEY.scanHistory, area: "local", group: "scan" },
  { key: DEVICE_DATA_KEY.scanMemory, area: "local", group: "scan" },
  { key: DEVICE_DATA_KEY.consentEvents, area: "local", group: "research" },
  { key: DEVICE_DATA_KEY.cropSamples, area: "local", group: "research" },
  { key: DEVICE_DATA_KEY.funnelEvents, area: "local", group: "analytics" },
  { key: DEVICE_DATA_KEY.funnelVisitor, area: "local", group: "analytics" },
  { key: DEVICE_DATA_KEY.funnelSession, area: "session", group: "analytics" },
  { key: DEVICE_DATA_KEY.funnelFlushed, area: "local", group: "analytics" },
  { key: DEVICE_DATA_KEY.labels, area: "local", group: "research" },
  { key: DEVICE_DATA_KEY.pilotNotes, area: "local", group: "research" },
  { key: DEVICE_DATA_KEY.pilotSession, area: "local", group: "research" },
  { key: DEVICE_DATA_KEY.purchases, area: "local", group: "activity" },
  { key: DEVICE_DATA_KEY.checkins, area: "local", group: "activity" },
  { key: DEVICE_DATA_KEY.careIntents, area: "local", group: "activity" },
  { key: DEVICE_DATA_KEY.scan, area: "session", group: "scan" },
  { key: DEVICE_DATA_KEY.reads, area: "session", group: "scan" },
  { key: DEVICE_DATA_KEY.survey, area: "session", group: "survey" },
  { key: DEVICE_DATA_KEY.reportStep, area: "session", group: "preferences" },
  { key: DEVICE_DATA_KEY.surveyDraft, area: "session", group: "survey" },
  { key: DEVICE_DATA_KEY.checkinDraft, area: "session", group: "activity" },
  { key: DEVICE_DATA_KEY.studioDraft, area: "session", group: "scan" },
  { key: DEVICE_DATA_KEY.skinLog, area: "local", group: "activity" },
  { key: DEVICE_DATA_KEY.shelf, area: "local", group: "activity" },
  { key: DEVICE_DATA_KEY.friendType, area: "session", group: "survey" },
  { key: DEVICE_DATA_KEY.reloaded, area: "session", group: "survey" },
  { key: DEVICE_DATA_KEY.deviceStart, area: "local", group: "survey" },
  { key: DEVICE_DATA_KEY.tabStart, area: "session", group: "survey" },
] as const satisfies readonly DeviceDataEntry[];

/** Everything ARU keeps in this tab only. For when another tab deleted the device's data:
 *  what this one still holds would be saved again by the next report it opened. */
export function clearTabData(): void {
  clearHalfLog();
  for (const entry of DEVICE_DATA_KEYS) if (entry.area === "session") sessionRemove(entry.key);
}

/** Tells the other tabs. They hear of it through this key going away, and removing one that
 *  is not there says nothing, so it is written first. */
function announceDeletion(local: () => DeviceStorageArea): void {
  try {
    local().setItem?.(DEVICE_DATA_KEY.deviceStart, "");
  } catch {
    // Refused, as it was for everything else. There is no other tab's data to clear.
  }
}

/** One person's result, what led to it and what they kept beside it (the weekly log, the
 *  shelf, check-ins), for a device handed to the next participant. The research records
 *  (labels, crops, consent events, notes) and the usage events stay. */
export function clearPersonResult(): void {
  clearHalfLog();
  announceDeletion(() => localStorage);
  for (const { key, area, group } of DEVICE_DATA_KEYS) {
    if (group !== "scan" && group !== "survey" && group !== "activity" && key !== DEVICE_DATA_KEY.reportStep) continue;
    if (area === "session") {
      sessionRemove(key);
      continue;
    }
    try {
      localStorage.removeItem(key);
    } catch {
      // Storage that refuses this held nothing of theirs either.
    }
  }
}

type DeviceStorageArea = Pick<Storage, "getItem" | "removeItem"> & Partial<Pick<Storage, "setItem">>;
export type DeviceStorage = { local: DeviceStorageArea; session: DeviceStorageArea };

export function remainingDeviceDataKeys(storage: DeviceStorage): string[] {
  return DEVICE_DATA_KEYS.flatMap((entry) => {
    try {
      return storage[entry.area].getItem(entry.key) === null ? [] : [entry.key];
    } catch {
      return [entry.key];
    }
  });
}

export function clearAllDeviceData(storage: DeviceStorage): string[] {
  // The funnel's session-scoped values can be held in memory instead of in
  // `sessionStorage` when the browser refuses it (`lib/session-store.ts`). Those are
  // device data too, so a deletion that walked the two stores alone would leave the
  // submitted survey and the scan reads alive for the rest of the tab session.
  clearSessionFallback();
  clearHalfLog();
  announceDeletion(() => storage.local);
  for (const entry of DEVICE_DATA_KEYS) {
    try {
      storage[entry.area].removeItem(entry.key);
    } catch {
      // Verification below reports keys that storage refused to delete.
    }
  }
  return remainingDeviceDataKeys(storage);
}
