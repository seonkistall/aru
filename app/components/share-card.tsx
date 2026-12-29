"use client";

import { webFontReady } from "@/lib/web-font";
import { forwardRef, Fragment, useLayoutEffect, useRef } from "react";
import { getLang, t, type Lang } from "@/lib/i18n/core";
import { axesOf, type Axis, type TextureKey } from "@/lib/texture-type";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import { SITE_HOST } from "@/lib/share-type";
import { TextureImage, texBg } from "@/app/components/texture-image";
import { Wordmark } from "@/app/components/brand";

// The one image this product puts into a chat or a story: the texture type as a poster.
//
// /studio is its only renderer. It carries the type's name, its one line, a word per axis,
// the wordmark, and the question with the site's name under it: a story or a saved picture
// has no link, so this line is the only way from it to the test. No number, and nothing the
// camera read. The visitor's own link reaches the share SHEET, not the picture.

export type CardFormat = "story" | "post";

/** In CSS pixels, and always laid out at exactly this size: rasterize() triples it, so the
 *  PNG is 1080 wide on every phone. A page that has less room scales the card with a
 *  transform on a parent, which the rasterizer does not see. */
export const CARD_SIZE: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 360, height: 640 },
  post: { width: 360, height: 480 },
};

const MARGIN = 24;
/** The tallest a name of one or two lines may get, in CSS pixels. Short names stop here,
 *  long ones at the margins. */
const NAME_HEIGHT: Record<CardFormat, readonly [number, number]> = { story: [190, 224], post: [150, 176] };

// Where the texture sits: its width, and the centre of the image from the inline-start and
// top edges, all in CSS pixels. Every shape leans somewhere else, so each is placed by eye;
// all of them run off at least one edge.
type Art = { size: number; x: number; y: number };
const ART: Record<CardFormat, Record<TextureKey, Art>> = {
  story: {
    watergel: { size: 760, x: 236, y: 474 },
    jelly: { size: 700, x: 265, y: 545 },
    dew: { size: 760, x: 180, y: 520 },
    foam: { size: 660, x: 246, y: 548 },
    cream: { size: 660, x: 240, y: 512 },
    balm: { size: 620, x: 320, y: 402 },
    milk: { size: 720, x: 280, y: 566 },
    cotton: { size: 660, x: 240, y: 530 },
  },
  post: {
    watergel: { size: 560, x: 304, y: 122 },
    jelly: { size: 520, x: 300, y: 104 },
    dew: { size: 560, x: 210, y: 150 },
    foam: { size: 500, x: 310, y: 100 },
    cream: { size: 520, x: 312, y: 90 },
    balm: { size: 560, x: 364, y: 120 },
    milk: { size: 500, x: 306, y: 104 },
    cotton: { size: 520, x: 312, y: 88 },
  },
};

// Japanese names have no space to break at, so the second half of the long ones is named
// here. A name that matches nothing stays on one line and is set smaller.
const SECOND_HALF = /(?=(?:ジェル|バーム)$)/;

function nameLines(name: string): string[] {
  return name.split(/\s+/).flatMap((word) => word.split(SECOND_HALF));
}

// How each script is set at this size. Arabic letters join, so they are never tracked.
const SETTING: Record<Lang, { tracking: string | number; leading: number; pull: string | number; gap: number }> = {
  ko: { tracking: "-0.025em", leading: 1, pull: "-0.02em", gap: 8 },
  en: { tracking: "-0.045em", leading: 1, pull: "-0.045em", gap: 8 },
  ja: { tracking: "-0.02em", leading: 1.12, pull: "-0.03em", gap: 13 },
  zh: { tracking: "-0.02em", leading: 1.12, pull: 0, gap: 13 },
  ar: { tracking: 0, leading: 1.34, pull: 0, gap: 18 },
};

/** Sets the name as large as its box allows. Measured, because each phone draws Japanese,
 *  Chinese and Arabic in its own font; the observer catches a web font that lands late. */
function useFit(width: number, height: number) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      // offsetWidth is layout size: the preview's scale() is not in it.
      const { offsetWidth, offsetHeight } = el;
      if (!offsetWidth || !offsetHeight) return;
      const now = parseFloat(getComputedStyle(el).fontSize);
      const next = now * Math.min(width / offsetWidth, height / offsetHeight);
      if (Math.abs(next - now) > 0.6) el.style.fontSize = `${next.toFixed(1)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  });
  return ref;
}

export const ShareCard = forwardRef<HTMLDivElement, { type: TextureKey; format: CardFormat }>(function ShareCard({ type, format }, ref) {
  const { width, height } = CARD_SIZE[format];
  const copy = TEXTURE_COPY[type];
  const axes = axesOf(type);
  const art = ART[format][type];
  const lang = getLang();
  const rtl = lang === "ar";
  const lines = nameLines(t(copy.name));
  const name = useFit(width - MARGIN * 2, NAME_HEIGHT[format][lines.length > 1 ? 1 : 0]);
  // `pull`: large glyphs bring their side bearing with them, so the name is moved back to
  // the margin the small text sits on.
  const { tracking, leading, pull, gap } = SETTING[lang];

  const address = (
    <p style={{ fontSize: 13, lineHeight: 1.4 }}>
      {t("내 피부는 어떤 제형일까?")}
      <br />
      <b dir="ltr" style={{ fontWeight: 700 }}>{SITE_HOST}</b>
    </p>
  );
  const word = (axis: Axis) => t(axes[axis] ? AXIS_COPY[axis].high : AXIS_COPY[axis].low);
  const title = (
    <>
      <p style={{ fontSize: 18, fontWeight: 600, lineHeight: 1.4 }}>{t("내 피부는")}</p>
      <h2
        ref={name}
        style={{ marginTop: format === "story" ? 5 : 0, marginInlineStart: pull, width: "max-content", whiteSpace: "nowrap", fontWeight: 800, lineHeight: leading, letterSpacing: tracking }}
      >
        {lines.map((line) => (
          <span key={line} style={{ display: "block" }}>{line}</span>
        ))}
      </h2>
      <p style={{ marginTop: gap, fontSize: 19, fontWeight: 500, lineHeight: 1.36, textWrap: "balance" }}>{t(copy.line)}</p>
    </>
  );

  return (
    // The colour is on the layer inside, not here: rasterize() paints this element's own
    // background white.
    <div ref={ref} data-testid="share-card" style={{ position: "relative", flex: "none", width, height, overflow: "hidden", color: "var(--ink)" }}>
      <div style={{ position: "absolute", inset: 0, background: texBg(type) }} />
      <div aria-hidden style={{ position: "absolute", width: art.size, insetInlineStart: art.x - art.size / 2, top: art.y - art.size / 2, transform: rtl ? "scaleX(-1)" : undefined }}>
        <TextureImage k={type} eager />
      </div>
      {format === "story" ? (
        <>
          <div style={{ position: "absolute", insetInline: MARGIN, top: 62 }}>
            <div style={{ position: "absolute", insetInlineEnd: 0, top: 2 }}><Wordmark height={22} /></div>
            {title}
          </div>
          <dl style={{ position: "absolute", insetInline: MARGIN, bottom: 78, margin: 0, display: "grid", gridTemplateColumns: "repeat(3, auto)", justifyContent: "space-between", gap: 10 }}>
            {AXES.map((axis) => (
              <div key={axis}>
                <dt style={{ fontSize: 13, fontWeight: 500 }}>{t(AXIS_COPY[axis].label)}</dt>
                <dd style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{word(axis)}</dd>
              </div>
            ))}
          </dl>
          <div style={{ position: "absolute", insetInline: MARGIN, bottom: 24 }}>{address}</div>
        </>
      ) : (
        <>
          <div style={{ position: "absolute", insetInlineStart: MARGIN, top: 24 }}><Wordmark height={22} /></div>
          <dl style={{ position: "absolute", insetInlineStart: MARGIN, top: 66, margin: 0, display: "grid", gridTemplateColumns: "auto auto", columnGap: 12, fontSize: 14 }}>
            {AXES.map((axis) => (
              <Fragment key={axis}>
                <dt style={{ fontWeight: 500 }}>{t(AXIS_COPY[axis].label)}</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{word(axis)}</dd>
              </Fragment>
            ))}
          </dl>
          <div style={{ position: "absolute", insetInline: MARGIN, bottom: 68 }}>{title}</div>
          <div style={{ position: "absolute", insetInline: MARGIN, bottom: 20 }}>{address}</div>
        </>
      )}
    </div>
  );
});

export type ShareMode = "web-share" | "download";
/** `image` is the finished PNG as a data URL. A download is a request nobody answers, so a
 *  caller that gets one shows the picture itself, which any browser can save by a long press. */
export type SharedCard = { mode: ShareMode; image: string };

function inUnicodeRange(range: string, points: Set<number>): boolean {
  if (!range) return true;
  return range.split(",").some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, "").split("-").map((hex) => parseInt(hex, 16));
    return [...points].some((point) => point >= from && point <= to);
  });
}

// The @font-face rules this card needs, with their files inlined. Left to itself the
// rasterizer downloads and embeds all 92 subsets of the web font (3 MB) for a dozen words,
// and by then a phone has forgotten the tap and refuses the share sheet. Undefined when a
// rule cannot be read, which is html-to-image's cue to do it its own way.
async function cardFonts(node: HTMLElement): Promise<string | undefined> {
  try {
    const points = new Set([...(node.textContent ?? "")].map((ch) => ch.codePointAt(0) ?? 0));
    const stack = getComputedStyle(node).fontFamily;
    const faces: Promise<string>[] = [];
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "");
        if (!stack.includes(family) || !inUnicodeRange(rule.style.getPropertyValue("unicode-range"), points)) continue;
        const source = /url\(["']?([^"')]+)["']?\)/.exec(rule.cssText);
        if (!source) continue;
        faces.push(readAsDataUrl(new URL(source[1], sheet.href ?? document.baseURI).href).then((data) => rule.cssText.replace(source[0], `url("${data}")`)));
      }
    }
    return (await Promise.all(faces)).join("\n");
  } catch {
    return undefined;
  }
}

async function readAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`font ${response.status}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function rasterize(node: HTMLElement): Promise<string> {
  await webFontReady();
  // The rasterizer clones the card as it stands: a texture still on its way would be left
  // out of the picture, and one that failed to load should be an error, not a blank card.
  await Promise.all([...node.querySelectorAll("img")].map((img) => img.decode()));
  // Load html-to-image only when the user actually shares, so it isn't in the bundle of
  // a page that merely shows a card.
  const { toPng } = await import("html-to-image");
  const options = { pixelRatio: 3, cacheBust: true, backgroundColor: "#ffffff", fontEmbedCSS: await cardFonts(node) };
  // WebKit (every iPhone browser) can draw the first pass before the texture inside it is
  // decoded, which leaves a bare colour block. A pass thrown away first gives it that time.
  if ("GestureEvent" in window) await toPng(node, options);
  return toPng(node, options);
}

// Decode the rasterized data: URL in process. This used to be
// `await (await fetch(dataUrl)).blob()`, which the app's OWN header refuses: the CSP in
// next.config.ts is `connect-src 'self'`, that directive governs fetch(), and it allows
// neither `data:` nor `blob:` — so the line threw `TypeError: Failed to fetch` for every
// user on every browser, before `navigator.canShare` was reached, which also made the
// download fallback below unreachable and meant `share_clicked` never fired for this
// surface. Widening connect-src would be the wrong direction for a hardened header, and
// createObjectURL + fetch does not help: `blob:` is refused by the same directive.
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const semi = header.indexOf(";");
  // `data:image/png` with no parameters is legal, and slicing to a -1 index would
  // silently truncate the type rather than fail — so end at the comma when there is no
  // semicolon. The File built below names image/png explicitly either way; this keeps
  // the helper correct for a caller that does not.
  const type = header.slice(header.indexOf(":") + 1, semi === -1 ? undefined : semi) || "image/png";
  // toPng always returns base64; decode anything else via the URL escape form rather
  // than assuming, so a future rasterizer change degrades instead of corrupting.
  if (!header.includes(";base64")) return new Blob([decodeURIComponent(body)], { type });
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

// Rasterize the card and hand it to the OS share sheet, falling back to a PNG
// download where Web Share with files is unavailable (most desktop browsers).
// onShare fires right AFTER the action completes, so a caller logs only a share
// that happened, under its own surface label: a dismissed sheet records nothing.
// AbortError (user dismissed the sheet) propagates so the caller can ignore it
// silently. (The comment used to say "right before the action"; every call below
// sits after it. Corrected 2026-10-04, cycle 76.)
export async function shareCardImage(
  node: HTMLElement,
  opts?: { onShare?: (mode: ShareMode) => void; shareUrl?: string }
): Promise<SharedCard> {
  const dataUrl = await rasterize(node);
  const file = new File([dataUrlToBlob(dataUrl)], "aru-skin-card.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      // Include the deep link so the shared post carries a way back to aru (viral
      // loop); platforms that ignore url alongside files still share the image.
      await navigator.share({
        files: [file],
        title: t("내 피부는 어떤 제형일까?"),
        ...(opts?.shareUrl ? { text: t("질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요."), url: opts.shareUrl } : {}),
      });
      opts?.onShare?.("web-share");
      return { mode: "web-share", image: dataUrl };
    } catch (error) {
      // User dismissed the sheet — that's a cancel, not a failure; propagate.
      if ((error as Error).name === "AbortError") throw error;
      // Web Share rejected (e.g. iOS drops user activation after the async
      // raster) — fall through to the download so the user still gets a card.
    }
  }
  save(dataUrl);
  opts?.onShare?.("download");
  return { mode: "download", image: dataUrl };
}

export async function downloadCardImage(node: HTMLElement): Promise<SharedCard> {
  const image = await rasterize(node);
  save(image);
  return { mode: "download", image };
}

function save(dataUrl: string): void {
  const a = document.createElement("a");
  a.download = "aru-skin-card.png";
  a.href = dataUrl;
  a.click();
}
