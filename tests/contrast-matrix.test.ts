import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXTURE_KEYS } from "@/lib/texture-type";

/**
 * Contrast is a property of a PAIR, so it is held as a pair table and not as a list of
 * screens. Three times a text colour that clears WCAG 2.2 AA on white shipped on a tinted
 * surface where it does not, and each time someone found it by rendering one screen.
 *
 * Every ratio is computed from the values in app/globals.css with the WCAG formula
 * (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio):
 *
 *  1. PAIRS: every pair the design allows for text, each at 4.5 or more.
 *  2. The texture blocks: ink on all eight, and nothing lighter than ink, because the
 *     orange one only has room for ink.
 *  3. Two source guards, since the table is only as good as its inputs: every token used
 *     as a `color:` or as a background in app/ must be defined in app/globals.css and
 *     listed here. An undefined one is not hypothetical: `color: var(--danger)` with no
 *     such token rendered two save-failure messages in the inherited ink.
 *
 * The rendered counterpart, which reads the painted background instead of the token, is
 * tests/e2e/tinted-surface-contrast.regression-35.spec.ts. The research screens (/ops,
 * /pilot, /eval) are not scanned.
 */
const CSS = readFileSync("app/globals.css", "utf8");
const T: Record<string, string> = {};
for (const m of CSS.matchAll(/^\s*(--[a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/gm)) T[m[1]] = m[2].toLowerCase();

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXTURES = TEXTURE_KEYS.map((key) => `--tex-${key}`);

/** Where each text colour may sit. A pair missing here is a pair the design does not use. */
const PAIRS: Record<string, string[]> = {
  "--ink": ["--paper", "--surface", "--surface-tint", ...TEXTURES],
  "--ink-soft": ["--paper", "--surface", "--surface-tint"],
  "--text-muted": ["--paper", "--surface", "--surface-tint"],
  "--muted": ["--paper", "--surface", "--surface-tint"],
  "--alert": ["--paper", "--surface", "--surface-tint"],
  "--success": ["--paper", "--surface", "--surface-tint"],
  "--paper": ["--ink", "--ink-soft"],
};
const TEXT_TOKENS = Object.keys(PAIRS);
const BACKGROUND_TOKENS = [...new Set(Object.values(PAIRS).flat())];

/** Backgrounds of childless elements: rules, bars, dots, the track behind a knob. No text
 *  can sit on them, so SC 1.4.3 does not reach them. */
const NO_TEXT_BACKGROUNDS = ["--line", "--success", "--muted"];

const APP_FILES: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "ops" || name === "pilot" || name === "eval") continue;
      walk(full);
    } else if (/\.(tsx|ts|css)$/.test(name)) APP_FILES.push(full);
  }
})("app");

function used(pattern: RegExp): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of APP_FILES) {
    for (const m of readFileSync(file, "utf8").matchAll(pattern)) {
      for (const v of m[0].match(/--[a-z-]+/g) ?? []) if (!found.has(v)) found.set(v, file);
    }
  }
  return found;
}

describe("the app/globals.css contrast matrix", () => {
  it("parses every colour token it needs out of app/globals.css", () => {
    for (const token of [...TEXT_TOKENS, ...BACKGROUND_TOKENS, ...NO_TEXT_BACKGROUNDS]) {
      expect(T[token], `${token} is not defined in app/globals.css`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("every pair the design allows for text clears 4.5", () => {
    const failing = Object.entries(PAIRS).flatMap(([fg, backgrounds]) =>
      backgrounds.filter((bg) => contrast(T[fg], T[bg]) < 4.5).map((bg) => `${fg} on ${bg} = ${contrast(T[fg], T[bg]).toFixed(2)}`),
    );
    expect(failing).toEqual([]);
  });

  // Why "text on a block is ink" is a rule and not a preference: remove it and these fail.
  it("shows that muted text does not clear every texture block", () => {
    for (const fg of ["--text-muted", "--alert"]) expect(TEXTURES.filter((bg) => contrast(T[fg], T[bg]) < 4.5).length, fg).toBeGreaterThan(0);
  });

  it("every token used as a colour in app/ is defined in app/globals.css and listed here", () => {
    for (const [token, file] of used(/(?:^|[^-a-zA-Z])color: *[^;,}]*/gm)) {
      expect(T[token], `${token} is used as a colour in ${file} but is not defined in app/globals.css`).toBeDefined();
      expect(TEXT_TOKENS, `${token} (${file}) is not in PAIRS, so nothing checks it`).toContain(token);
    }
  });

  it("every token used as a background in app/ is defined in app/globals.css and listed here", () => {
    for (const [token, file] of used(/background(?:Color)?: *[^;,}]*/gm)) {
      // `var(--tex-${key})` is texBg(), which takes a TextureKey; all eight are in PAIRS.
      if (token === "--tex-") continue;
      expect(T[token], `${token} is used as a background in ${file} but is not defined in app/globals.css`).toBeDefined();
      expect([...BACKGROUND_TOKENS, ...NO_TEXT_BACKGROUNDS], `${token} (${file}) is not listed, so nothing checks the text on it`).toContain(token);
    }
  });
});
