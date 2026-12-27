// The fresh-tab half of `lib/last-result.ts`: hands the saved result back to the tab
// session, so every screen that reads the session sees it the way it would have had the
// survey been submitted in this tab.
//
// Why it exists. /report and /care used to RENDER from `aru_last_result` when the tab
// session held no survey, and leave the session empty. Every screen after them reads the
// session and nothing else, so: /survey (where /report's scan nudge leads, through /scan)
// came back with every answer gone; a scan taken in this tab never reached the report,
// because coming back found the session still without a survey and went down the same
// fallback again; and a days-old camera reading stayed on screen (on /report, beside a
// history strip that said "오늘").
//
// What it writes. The survey, when the tab has none or an older one: a test finished in
// another tab since replaces the answers this one was opened with. The reading, when the
// saved one goes with those answers or was taken after them and after this tab's own.
// `scan` and `reads` are one reading, written together by /scan, and move together: an old
// `reads` beside a new `scan` would describe a different photo from the one the picks were
// scored on.
//
// With the saved reading it also writes the marker /survey keeps after a submit: which
// scan hint the submitted answers already absorbed (`hintFor`, app/survey/page.tsx, saved
// with the answers). Without it /survey in this tab would add the saved scan's concerns back
// to the restored answers, re-pressing one the visitor had unpressed and submitted (the
// same-tab case is regression-49).
//
// What it does not write is `aru_last_result` itself. Resuming a result is not a new
// result; whether anything changed is the caller's call (`loadInitialView`,
// `app/report/page.tsx`). Nothing outside the tab session.
import { DEVICE_DATA_KEY } from "./device-data";
import { answeredAt, isNewer, isScanReads, isSkinReads, loadLastResult, reached, takenAfter } from "./last-result";
import { isSurvey, scanSignalConcerns, type ScanReads, type Survey } from "./recommend";
import { sessionGet, sessionRemove, sessionSet } from "./session-store";
import type { SkinReads } from "./skin";

// A draft /survey wrote on a mere look, before anything was tapped. /survey writes one on
// every mount and applies a draft over the submitted survey as "the newer of the two", so
// a look at /survey in this tab before /report resumed would wipe the resumed concerns and
// avoid list (an empty list is a real answer) and let a scan hint press its concerns
// again. A look leaves every answer field empty. One that reached the concerns question
// without a press also leaves hintFor "" when the scan in this tab flags nothing, or, when
// it flags something, concerns equal to exactly the hint's list, which the page pressed. A
// draft that holds any other answer is left alone. One the visitor emptied again by hand
// looks the same as a look and is treated as one, which drops nothing it held.
function sessionDraftIsUntouched(): boolean {
  try {
    const raw = sessionGet(DEVICE_DATA_KEY.surveyDraft);
    if (raw === null) return false;
    const draft = JSON.parse(raw) as Record<string, unknown> | null;
    if (!draft || typeof draft !== "object") return false;
    const empty = (value: unknown) =>
      value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
    if (!["type", "category", "budget", "avoid", "bare", "noon", "react"].every((key) => empty(draft[key]))) return false;
    if (empty(draft.hintFor)) return empty(draft.concerns);
    const hinted = typeof draft.hintFor === "string" ? draft.hintFor.split(",") : null;
    const concerns = draft.concerns;
    return (
      hinted !== null &&
      Array.isArray(concerns) &&
      concerns.length === hinted.length &&
      hinted.every((concern) => concerns.includes(concern))
    );
  } catch {
    return false;
  }
}

/**
 * A draft left before the concerns question holds no concerns, so /survey will take the
 * resumed ones, which this reading's hint was already added to. Without the mark it would
 * press again a concern the visitor had turned off.
 */
function absorbHint(hintFor: string): void {
  try {
    const draft = JSON.parse(sessionGet(DEVICE_DATA_KEY.surveyDraft) ?? "null") as Record<string, unknown> | null;
    if (!draft || typeof draft !== "object" || draft.concerns !== undefined || draft.hintFor) return;
    sessionSet(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ ...draft, hintFor }));
  } catch {}
}

function sessionValue(key: string): unknown {
  try {
    return JSON.parse(sessionGet(key) ?? "null");
  } catch {
    return null;
  }
}

/** The reading this tab holds. `scan` and `reads` are one photo, so one usable value stands
 *  for both. */
function tabReading(): { scan: ScanReads; reads: SkinReads | null } {
  const scan = sessionValue(DEVICE_DATA_KEY.scan);
  const reads = sessionValue(DEVICE_DATA_KEY.reads);
  return { scan: isScanReads(scan) ? scan : null, reads: isSkinReads(reads) ? reads : null };
}

type Latest = { survey: Survey; scan: ScanReads; reads: SkinReads | null; surveySaved: boolean; readingSaved: boolean };

/**
 * The latest result, of the one this tab holds and the one saved on the device, and which of
 * the two its answers and its photo came from. Reads only. The answers are the later ones,
 * the tab's own on a tie. Their own photo goes with them, unless the other side holds one
 * taken after both.
 */
export function latestResult(): Latest | null {
  const saved = loadLastResult();
  const held = sessionValue(DEVICE_DATA_KEY.survey);
  const mine = tabReading();
  if (!isSurvey(held)) {
    if (!saved) return null;
    // No answers in this tab. An undated photo was taken here by an earlier version of the
    // page; a dated one counts only if it is later than the answers it would join.
    const own = mine.scan?.ts === undefined ? Boolean(mine.scan || mine.reads) : takenAfter(mine.scan, saved.survey, saved.scan);
    return { survey: saved.survey, ...(own ? mine : { scan: saved.scan, reads: saved.reads }), surveySaved: true, readingSaved: !own };
  }
  if (!saved) return { survey: held, ...mine, surveySaved: false, readingSaved: false };
  const surveySaved = isNewer(saved.survey, held);
  const survey = surveySaved ? saved.survey : held;
  const readingSaved = surveySaved ? !takenAfter(mine.scan, survey, saved.scan) : takenAfter(saved.scan, survey, mine.scan);
  return { survey, ...(readingSaved ? { scan: saved.scan, reads: saved.reads } : mine), surveySaved, readingSaved };
}

/** A half-filled test from before the answers that take its place. One without a time was
 *  left by a submit, or by an earlier version of the page. */
function dropOlderDraft(survey: Survey, hadAnswers: boolean): void {
  const draft = sessionValue(DEVICE_DATA_KEY.surveyDraft);
  if (!draft || typeof draft !== "object") return;
  const { at } = draft as { at?: unknown };
  if (typeof at === "number" ? reached(at) <= answeredAt(survey) : hadAnswers) sessionRemove(DEVICE_DATA_KEY.surveyDraft);
}

function sessionPut(key: string, value: unknown): void {
  if (value) sessionSet(key, JSON.stringify(value));
  else sessionRemove(key);
}

/**
 * Makes the tab's session hold the latest result, and says whether it holds one.
 */
export function resumeLastResult(): boolean {
  const raw = sessionGet(DEVICE_DATA_KEY.survey);
  // Not a survey: /report and /care each send that visitor to the test.
  if (raw !== null && !isSurvey(sessionValue(DEVICE_DATA_KEY.survey))) return true;
  const latest = latestResult();
  if (!latest) return false;
  if (latest.readingSaved) {
    sessionPut(DEVICE_DATA_KEY.scan, latest.scan);
    sessionPut(DEVICE_DATA_KEY.reads, latest.reads);
  }
  if (!latest.surveySaved) return true;

  sessionSet(DEVICE_DATA_KEY.survey, JSON.stringify(latest.survey));
  dropOlderDraft(latest.survey, raw !== null);
  const untouched = sessionDraftIsUntouched();
  // Answers from before the hint was kept with them: they were given with this reading.
  const hintFor = !latest.readingSaved ? "" : typeof latest.survey.hintFor === "string" ? latest.survey.hintFor : scanSignalConcerns(latest.scan).join(",");
  if (hintFor && (untouched || sessionGet(DEVICE_DATA_KEY.surveyDraft) === null)) {
    sessionSet(DEVICE_DATA_KEY.surveyDraft, JSON.stringify({ hintFor }));
  } else if (untouched) {
    sessionRemove(DEVICE_DATA_KEY.surveyDraft);
  } else if (hintFor) {
    absorbHint(hintFor);
  }
  return true;
}
