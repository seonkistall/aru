/**
 * Which merchant a visitor is shown first.
 *
 * Olive Young, Naver and Coupang listings are for someone buying in Korea, in Korean. A
 * reader in any other language gets the web search first, which is the only one of the four
 * that can end at a shop near them. It is the UI's choice of order only: the link table,
 * the allowed hosts and the redirect stay in lib/commerce.ts.
 */
import { primaryCommerceLink, type CommerceLink } from "./commerce";
import { getLang, t } from "./i18n/core";

export function orderedShopLinks(product: { commerceLinks: CommerceLink[] }): CommerceLink[] {
  const byPriority = [...product.commerceLinks].sort((a, b) => a.priority - b.priority);
  if (getLang() === "ko") return byPriority;
  return [...byPriority.filter((link) => link.kind === "global"), ...byPriority.filter((link) => link.kind !== "global")];
}

export function firstShopLink(product: { commerceLinks: CommerceLink[] }): CommerceLink {
  return orderedShopLinks(product)[0] ?? primaryCommerceLink(product);
}

export function shopLinkLabel(link: CommerceLink): string {
  return link.kind === "global" ? t("파는 곳 찾아보기") : t("{label}에서 제품 보기", { label: t(link.label) });
}
