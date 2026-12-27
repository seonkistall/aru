import { DEVICE_DATA_KEY } from "./device-data";
import { isScanReads, loadLastResult } from "./last-result";
import { isSurvey, type ScanReads } from "./recommend";
import { sessionGet } from "./session-store";
import { textureType, type TextureKey } from "./texture-type";

function sessionValue(key: string): unknown {
  try {
    return JSON.parse(sessionGet(key) ?? "null");
  } catch {
    return null;
  }
}

/**
 * The type /report shows: this tab's answers and scan, or else the last saved result. Tab
 * first, because where the browser refuses to save, the answers exist only there. A value
 * of the wrong shape counts as absent. Reads only; nothing is written back.
 */
export function currentType(): TextureKey | null {
  const survey = sessionValue(DEVICE_DATA_KEY.survey);
  if (isSurvey(survey)) {
    const stored = sessionValue(DEVICE_DATA_KEY.scan);
    const scan: ScanReads = isScanReads(stored) ? stored : null;
    return textureType(survey, scan).key;
  }
  const last = loadLastResult();
  return last ? textureType(last.survey, last.scan).key : null;
}
