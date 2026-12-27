import { getLang } from "@/lib/i18n/core";
import type { Sku } from "@/lib/skus";

/** The name as it is printed on the pack and in Korean shops, for readers of another
 *  language: the translated name matches neither. In the phone's own typeface, because the
 *  web font sends Korean in pieces of about 25 KB each, for a line of small print. */
export function PackName({ sku }: { sku: Sku }) {
  if (getLang() === "ko") return null;
  return <p lang="ko" className="tiny" style={{ marginTop: 2, fontFamily: "system-ui, sans-serif" }}><bdi>{sku.brand} {sku.name}</bdi></p>;
}
