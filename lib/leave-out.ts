import { getCropSamples, saveCropSample } from "./crops";
import { DEVICE_DATA_KEY } from "./device-data";
import { getLabels, saveLabel } from "./labels";
import { loadLastResult } from "./last-result";
import { getScanHistory, pushScanHistory } from "./scan-history";
import { getScanMemory, rememberScan } from "./scan-memory";
import { sessionGet, sessionRemove, sessionSet } from "./session-store";

const READING = [DEVICE_DATA_KEY.scan, DEVICE_DATA_KEY.reads] as const;
type Reading = (string | null)[];

/** A photo's time in every store, and the reading the tab held before it. A photo that was
 *  asked to be taken again and the one taken after it are one person in front of the camera,
 *  so they are one entry with both times. */
export type Taken = { ts: number[]; before: Reading; again: boolean };

const readingHeld = (): Reading => READING.map(sessionGet);
const holdReading = (reading: Reading) => READING.forEach((key, i) => (reading[i] === null ? sessionRemove(key) : sessionSet(key, reading[i])));

/** The tab goes back to the photo inside the saved result, or to none: a later one would go
 *  into the next result, and over the saved one. */
export function holdSavedReading(): void {
  const saved = loadLastResult();
  if (readingHeld()[0] === null || (!saved && sessionGet(DEVICE_DATA_KEY.survey) !== null)) return;
  holdReading([saved?.scan, saved?.reads].map((kept) => (kept ? JSON.stringify(kept) : null)));
}

/** Call before this photo's own reading is stored. */
export function photoTaken(last: Taken | null, ts: number, again: boolean): Taken {
  return last?.again ? { ts: [...last.ts, ts], before: last.before, again } : { ts: [ts], before: readingHeld(), again };
}

/** Takes the rows of these photos out of one store and hands them back. */
function takeOut<Row extends { ts: number }>(key: string, rows: Row[], times: number[]): Row[] {
  const theirs = (row: Row) => times.includes(row?.ts);
  const gone = rows.filter(theirs);
  try {
    if (gone.length) localStorage.setItem(key, JSON.stringify(rows.filter((row) => !theirs(row))));
  } catch {
    // Storage that refuses this kept nothing either.
  }
  return gone;
}

/** Takes these photos out of the comparison only: make-up or glasses worn on one of the days
 *  read as a change in the skin. Returns the way back. */
export function setAside(ts: number[]): () => void {
  const compared = takeOut(DEVICE_DATA_KEY.scanMemory, getScanMemory(), ts);
  return () => compared.forEach(rememberScan);
}

/**
 * Takes a photo of somebody else out of everything that speaks of the person this phone
 * belongs to: the comparison, the scan strip, the reading their result opens with, and the
 * answer and picture kept for research, which stand under this person's consent or pilot
 * number. Returns the way back.
 *
 * The reading held before the photo is put back and not merely dropped: a result opened
 * with none is saved with none, over the owner's own.
 */
export function leaveOut({ ts, before }: Taken): () => void {
  const reading = readingHeld();
  const compare = setAside(ts);
  const shown = takeOut(DEVICE_DATA_KEY.scanHistory, getScanHistory(), ts);
  const answers = takeOut(DEVICE_DATA_KEY.labels, getLabels(), ts);
  const crops = takeOut(DEVICE_DATA_KEY.cropSamples, getCropSamples(), ts);
  holdReading(before);
  return () => {
    compare();
    shown.forEach(pushScanHistory);
    answers.forEach((row) => saveLabel(row));
    crops.forEach((row) => saveCropSample(row));
    holdReading(reading);
  };
}
