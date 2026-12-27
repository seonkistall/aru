/**
 * The browser an app opens links in. It has no address bar to allow the camera from, may
 * ignore a file download, and shares nothing it keeps with Safari or Chrome. Told by the
 * names these apps put in the user agent; one that hides its name reads as an ordinary browser.
 */
export function inAppBrowser(): boolean {
  return typeof navigator !== "undefined" && /KAKAOTALK|NAVER\(inapp|DaumApps|Instagram|Barcelona|FBAN|FBAV|\bLine\/|musical_ly|BytedanceWebview|TikTok|Twitter|MicroMessenger|; wv\)/i.test(navigator.userAgent ?? "");
}
