import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// Dictionaries load per locale in the browser (lib/i18n/core.ts); this test switches
// language synchronously, so it registers all four up front.
import "@/lib/i18n/all";
import { LANGS, setCurrentLang, t, type Lang } from "@/lib/i18n/core";
import { efficacyClean } from "@/lib/recommend";
import { BANNED_BY_LANG } from "@/lib/claim-filter";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";

/**
 * Every string `app/components/share-card.tsx` can put into the shared PNG or the share
 * sheet, in every locale, against both claim gates.
 *
 * The card is the product's only built-in viral surface: the image leaves the device and
 * lands in a chat where nothing downstream filters it. None of it is LLM output, so none
 * of it runs through `reasonClean()`. Authored copy is edited by hand, and an edit that
 * reads "reduces oil" would ship into a shareable image with no gate in the way.
 *
 * The enumeration is closed. The card draws a fixed phrase, a type's name and line, a
 * label and a word per axis, and one question from the share sheet beside the site's
 * address. The brand is the SVG wordmark, which no language changes.
 */
const CARD_CHROME = ["내 피부는"];

// share-card.tsx passes these to navigator.share() alongside the PNG, so they are
// part of what a recipient sees even though they are not drawn on the image.
const SHARE_SHEET = ["내 피부는 어떤 제형일까?", "질문 5개면 알 수 있어요. 가입도, 사진도 필요 없어요."];

const TYPES = Object.values(TEXTURE_COPY).flatMap(({ name, line }) => [name, line]);
const AXIS_WORDS = AXES.flatMap((axis) => Object.values(AXIS_COPY[axis]));

const SOURCE_STRINGS = [...CARD_CHROME, ...SHARE_SHEET, ...TYPES, ...AXIS_WORDS];

const LANG_CODES: Lang[] = LANGS.map((l) => l.code);

describe("share card claim gates", () => {
  it("names every string the card and the share sheet translate", () => {
    // Guards the list itself: a fixed phrase added to the component has to be added here,
    // or it would leave the device unchecked.
    const source = readFileSync(resolve(__dirname, "../app/components/share-card.tsx"), "utf8");
    const literals = [...source.matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)].map(([, text]) => text);
    expect(new Set(literals)).toEqual(new Set([...CARD_CHROME, ...SHARE_SHEET]));
    expect(TYPES).toHaveLength(16);
    expect(AXIS_WORDS).toHaveLength(9);
  });

  for (const lang of LANG_CODES) {
    it(`passes efficacyClean() in ${lang}`, () => {
      setCurrentLang(lang);
      const flagged = SOURCE_STRINGS.map((s) => ({ s, r: efficacyClean(t(s)) })).filter((x) => !x.r.ok);
      expect(flagged.map((x) => `${t(x.s)} -> ${x.r.flagged.join(",")}`)).toEqual([]);
    });

    it(`stays clear of BANNED_BY_LANG in ${lang}`, () => {
      setCurrentLang(lang);
      const banned = BANNED_BY_LANG[lang];
      // ko has no BANNED_BY_LANG entry — efficacyClean() is the Korean list.
      if (!banned) {
        expect(lang).toBe("ko");
        return;
      }
      const hits = SOURCE_STRINGS.map((s) => t(s)).filter((s) => banned.test(s));
      expect(hits).toEqual([]);
    });
  }

  it("leaves no Hangul in any non-Korean locale", () => {
    for (const lang of LANG_CODES.filter((l) => l !== "ko")) {
      setCurrentLang(lang);
      const leaks = SOURCE_STRINGS.filter((s) => /[가-힣]/.test(t(s)));
      expect(leaks).toEqual([]);
    }
  });
});
