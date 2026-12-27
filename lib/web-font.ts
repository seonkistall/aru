/**
 * The web font, fetched once the page's own script is running.
 *
 * Its stylesheet used to be part of the page's. That held back the first paint, and on a
 * page whose HTML is Korean the browser then fetched the font's many small files ahead of the
 * scripts: on a slow connection a friend's type page showed its button long before the
 * button did anything. Until the font arrives the text is in the phone's own face.
 */
let stylesheet: Promise<unknown> | null = null;

export function loadWebFont(): Promise<unknown> {
  // A refused request is not remembered, so the next caller asks again.
  stylesheet ??= import("pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css").catch(() => {
    stylesheet = null;
  });
  return stylesheet;
}

/** Resolves when the text on screen is in the face it will keep, or the font cannot be had. */
export async function webFontReady(): Promise<void> {
  await loadWebFont();
  // The files are asked for by the first layout that uses the new rules.
  void document.body.offsetWidth;
  await document.fonts?.ready;
}
