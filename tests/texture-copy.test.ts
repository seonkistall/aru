import { describe, expect, it } from "vitest";
import { tIn } from "@/lib/i18n/server";
import { efficacyClean } from "@/lib/recommend";
import { AXES, AXIS_COPY, TEXTURE_COPY } from "@/lib/texture-copy";
import { TEXTURE_KEYS } from "@/lib/texture-type";
import { TYPE_PAGE_LANGS } from "@/lib/type-pages";

/**
 * The type is a cosmetic preference label shown on public pages in five languages, so no
 * line of it may say what skin has or what a product does to it. `efficacyClean` reads
 * Korean; the other four languages get their own list here.
 */
const CLAIMS = {
  en: /\b(treat|cure|heal|diagnos|repair|anti-?ag|wrinkle|whiten|reduc|prevent|remov|reliev|improv|dermatolog|acne)/i,
  ja: /治療|治る|改善|美白|シワ|しわ|予防|除去|診断|効果|効能|緩和|再生|ニキビ/,
  zh: /治疗|治愈|改善|美白|祛|除皱|皱纹|预防|去除|诊断|功效|效果|缓解|修复|再生|痘/,
  ar: /علاج|يعالج|شفاء|تشخيص|تبييض|تجاعيد|يمنع|يزيل|إزالة|فعالية|يخفف|يحسن|تجديد/,
} as const;

const lines = TEXTURE_KEYS.flatMap((key) => {
  const copy = TEXTURE_COPY[key];
  return [copy.name, copy.line, copy.body, ...copy.likes, copy.skip, copy.tip].map((text) => ({ key, text }));
});
const axisWords = AXES.flatMap((axis) => Object.values(AXIS_COPY[axis])).filter((value): value is string => typeof value === "string");

describe("the eight texture types' copy", () => {
  it("covers every type with every part", () => {
    expect(Object.keys(TEXTURE_COPY).sort()).toEqual([...TEXTURE_KEYS].sort());
    expect(lines).toHaveLength(TEXTURE_KEYS.length * 8);
    for (const { key, text } of lines) expect(text.trim(), key).not.toBe("");
  });

  it("gives every type its own name and its own line", () => {
    for (const part of ["name", "line"] as const) {
      expect(new Set(TEXTURE_KEYS.map((key) => TEXTURE_COPY[key][part])).size).toBe(TEXTURE_KEYS.length);
    }
  });

  it("makes no claim in Korean", () => {
    for (const text of [...lines.map((line) => line.text), ...axisWords]) expect(efficacyClean(text), text).toEqual({ ok: true, flagged: [] });
  });

  for (const lang of TYPE_PAGE_LANGS.filter((code): code is keyof typeof CLAIMS => code !== "ko")) {
    it(`is translated and makes no claim in ${lang}`, () => {
      for (const text of [...lines.map((line) => line.text), ...axisWords]) {
        const said = tIn(lang, text);
        expect(said, `no ${lang} translation: ${text}`).not.toMatch(/[가-힣]/);
        expect(said, text).not.toMatch(CLAIMS[lang]);
      }
    });
  }

  it("keeps the names different from one another in every language", () => {
    for (const lang of TYPE_PAGE_LANGS) {
      expect(new Set(TEXTURE_KEYS.map((key) => tIn(lang, TEXTURE_COPY[key].name))).size, lang).toBe(TEXTURE_KEYS.length);
    }
  });
});
