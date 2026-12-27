import { latestResult } from "./resume-last-result";
import { textureType, type TextureKey } from "./texture-type";

/** The type /report shows, read without opening it: nothing is written back. */
export function currentType(): TextureKey | null {
  const latest = latestResult();
  return latest && textureType(latest.survey, latest.scan).key;
}
